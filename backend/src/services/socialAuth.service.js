import argon2 from 'argon2';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../utils/HttpError.js';
import { createSession } from './session.service.js';
import { randomSecret, socialEmail, safeDisplayName } from '../lib/socialAuthRules.js';

const googleJwks = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const TIMEOUT = 8000;
async function tokenRequest(url, data, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', ...headers },
    body: new URLSearchParams(data).toString(),
  });
  if (!response.ok) throw new HttpError(400, 'OAUTH_PROVIDER_ERROR', 'Provider declined the authorization');
  const json = await response.json();
  if (json.error || (!json.access_token && !json.id_token))
    throw new HttpError(400, 'OAUTH_PROVIDER_ERROR', 'Provider did not return a valid token');
  return json;
}
async function getGithubIdentity(token) {
  async function api(endpoint) {
    const r = await fetch(`https://api.github.com${endpoint}`, {
      signal: AbortSignal.timeout(TIMEOUT),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'API-Monitor-v46',
      },
    });
    if (!r.ok) throw new HttpError(400, 'OAUTH_PROVIDER_ERROR', 'GitHub identity unavailable');
    return r.json();
  }
  const [profile, emails] = await Promise.all([api('/user'), api('/user/emails')]);
  if (!Number.isSafeInteger(profile.id)) throw new HttpError(400, 'OAUTH_INVALID', 'Invalid GitHub account');
  const verified = Array.isArray(emails)
    ? emails.find((e) => e.primary && e.verified)?.email || emails.find((e) => e.verified)?.email
    : null;
  return {
    provider: 'github',
    subject: String(profile.id),
    name: profile.name || profile.login,
    verifiedEmail: verified,
  };
}
export async function exchangeIdentity(
  provider,
  { code, verifier, nonce, callback, clientId, clientSecret },
) {
  if (provider === 'github') {
    const token = await tokenRequest('https://github.com/login/oauth/access_token', {
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: callback,
      code_verifier: verifier,
    });
    return getGithubIdentity(token.access_token);
  }
  if (provider !== 'google') throw new HttpError(400, 'OAUTH_INVALID', 'Unsupported OAuth provider');
  const tokenEndpoint = 'https://oauth2.googleapis.com/token';
  const params = {
    grant_type: 'authorization_code',
    code,
    redirect_uri: callback,
    client_id: clientId,
    code_verifier: verifier,
  };
  params.client_secret = clientSecret;
  const tokens = await tokenRequest(tokenEndpoint, params);
  if (typeof tokens.id_token !== 'string')
    throw new HttpError(400, 'OAUTH_INVALID', 'Missing identity token');
  const opts = {
    issuer: ['accounts.google.com', 'https://accounts.google.com'],
    audience: clientId,
    algorithms: ['RS256'],
  };
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(tokens.id_token, googleJwks, opts));
  } catch {
    throw new HttpError(400, 'OAUTH_INVALID', 'Identity signature verification failed');
  }
  if (!claims.sub || claims.nonce !== nonce)
    throw new HttpError(400, 'OAUTH_INVALID', 'Identity nonce mismatch');
  if (claims.email_verified !== true || typeof claims.email !== 'string')
    throw new HttpError(400, 'OAUTH_INVALID', 'Verified Google email is required');
  return {
    provider: 'google',
    subject: String(claims.sub),
    name: claims.name || claims.given_name || claims.preferred_username,
    verifiedEmail: String(claims.email),
  };
}

export async function completeSocialLogin(identity, linkUserId = null) {
  if (!['google', 'github'].includes(identity.provider) || !/^[\w:.-]{1,255}$/.test(identity.subject)) {
    throw new HttpError(400, 'OAUTH_INVALID', 'Invalid provider identity');
  }
  const email = socialEmail(identity);
  let user;
  try {
    user = await prisma.$transaction(async (tx) => {
      const linked = await tx.socialAccount.findUnique({
        where: {
          provider_providerSubject: { provider: identity.provider, providerSubject: identity.subject },
        },
        include: { user: true },
      });
      if (linkUserId) {
        const account = await tx.user.findUnique({ where: { id: linkUserId } });
        if (!account) throw new HttpError(401, 'UNAUTHORIZED', 'Account unavailable');
        if (linked && linked.userId !== linkUserId)
          throw new HttpError(409, 'ACCOUNT_ALREADY_LINKED', 'Provider account belongs to another user');
        if (!linked)
          await tx.socialAccount.create({
            data: { userId: linkUserId, provider: identity.provider, providerSubject: identity.subject },
          });
        return account;
      }
      if (linked) return linked.user;
      // NEVER automatically merge a social account with a password account by email alone.
      const collision = await tx.user.findUnique({ where: { email }, select: { id: true } });
      if (collision)
        throw new HttpError(
          409,
          'ACCOUNT_LINK_REQUIRED',
          'Sign in with your existing account, then link this provider in Account settings',
        );
      return tx.user.create({
        data: {
          name: safeDisplayName(identity.name, identity.provider),
          email,
          passwordHash: await argon2.hash(randomSecret(48), { type: argon2.argon2id }),
          passwordLoginEnabled: false,
          socialAccounts: { create: { provider: identity.provider, providerSubject: identity.subject } },
          workspaces: { create: { name: 'My Workspace', projects: { create: { name: 'My Project' } } } },
        },
      });
    });
  } catch (error) {
    if (error?.code === 'P2002')
      throw new HttpError(409, 'ACCOUNT_ALREADY_LINKED', 'Provider identity or email already registered');
    throw error;
  }
  return createSession(user);
}
export async function listSocialAccounts(userId) {
  const [user, linked] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { passwordLoginEnabled: true } }),
    prisma.socialAccount.findMany({
      where: { userId },
      select: { provider: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Account unavailable');
  return { passwordLoginEnabled: user.passwordLoginEnabled, linked };
}
export async function unlinkSocialAccount(userId, provider) {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { passwordLoginEnabled: true } });
    if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Account unavailable');
    const count = await tx.socialAccount.count({ where: { userId } });
    if (!user.passwordLoginEnabled && count <= 1)
      throw new HttpError(409, 'LAST_LOGIN_METHOD', 'Cannot disconnect the only sign-in method');
    const result = await tx.socialAccount.deleteMany({ where: { userId, provider } });
    if (!result.count) throw new HttpError(404, 'NOT_LINKED', 'Provider not linked');
    return { disconnected: true };
  });
}
