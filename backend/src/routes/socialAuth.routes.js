import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { verifyAccessToken } from '../utils/jwt.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireAuthOrigin } from '../middleware/authOrigin.middleware.js';
import { HttpError } from '../utils/HttpError.js';
import { prisma } from '../lib/prisma.js';
import { setRefreshCookie } from '../utils/refreshToken.js';
import {
  completeSocialLogin,
  exchangeIdentity,
  listSocialAccounts,
  unlinkSocialAccount,
} from '../services/socialAuth.service.js';
import {
  SOCIAL_COOKIE_NAME,
  OAUTH_TTL_MS,
  randomSecret,
  socialHash,
  pkceChallenge,
  equalSecret,
  validProvider,
  socialProviderConfig,
  publicOrigin,
  safeOAuthError,
} from '../lib/socialAuthRules.js';

const router = Router();
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Thử lại sau.' } },
});
const cookiePath = '/api/v1/auth/social';
function oauthCookieOptions() {
  return { path: cookiePath, httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true' };
}
function redirectUri(provider) {
  return `${publicOrigin()}${cookiePath}/${provider}/callback`;
}
function oauthUrl(provider, config, state, verifier, nonce) {
  const endpoints = {
    google: 'https://accounts.google.com/o/oauth2/v2/auth',
    github: 'https://github.com/login/oauth/authorize',
  };
  const url = new URL(endpoints[provider]);
  const params = {
    client_id: config.id,
    redirect_uri: redirectUri(provider),
    response_type: 'code',
    state,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: 'S256',
    scope:
      provider === 'google'
        ? 'openid email profile'
        : provider === 'github'
          ? 'read:user user:email'
          : 'openid profile',
  };
  if (provider === 'google') params.nonce = nonce;
  if (provider === 'google') params.prompt = 'select_account';
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  return url.toString();
}
function readBearer(req) {
  return /^Bearer\s+(\S+)$/i.exec(req.get('Authorization') || '')?.[1] || null;
}
router.get('/providers', (_req, res) =>
  res.json({
    success: true,
    data: Object.fromEntries(['google', 'github'].map((p) => [p, Boolean(socialProviderConfig(p))])),
  }),
);
router.post('/:provider/start', requireAuthOrigin, limiter, async (req, res) => {
  const provider = req.params.provider;
  if (!validProvider(provider)) throw new HttpError(404, 'PROVIDER_NOT_FOUND', 'Unknown provider');
  const config = socialProviderConfig(provider);
  if (!config) throw new HttpError(400, 'OAUTH_NOT_CONFIGURED', 'Provider chưa được cấu hình trên backend.');
  const mode = req.body?.mode || 'login';
  if (!['login', 'link'].includes(mode)) throw new HttpError(400, 'INVALID_MODE', 'Invalid sign-in mode');
  let userId = null;
  if (mode === 'link') {
    const token = readBearer(req);
    if (!token) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in before linking an account');
    let claims;
    try {
      claims = (await verifyAccessToken(token)).sub;
    } catch {
      throw new HttpError(401, 'UNAUTHORIZED', 'Invalid session');
    }
    userId = claims || null;
    if (!userId || !(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })))
      throw new HttpError(401, 'UNAUTHORIZED', 'Account unavailable');
  }
  const state = randomSecret();
  const verifier = randomSecret(48);
  const nonce = randomSecret();
  const expiresAt = new Date(Date.now() + OAUTH_TTL_MS);
  await prisma.socialOauthAttempt.create({
    data: { stateHash: socialHash(state), provider, mode, userId, codeVerifier: verifier, nonce, expiresAt },
  });
  res.cookie(SOCIAL_COOKIE_NAME, state, { ...oauthCookieOptions(), maxAge: OAUTH_TTL_MS });
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ success: true, data: { url: oauthUrl(provider, config, state, verifier, nonce) } });
});
router.get('/:provider/callback', limiter, async (req, res) => {
  const provider = req.params.provider;
  const origin = publicOrigin();
  let errorCode = 'OAUTH_FAILED';
  const finish = (code, linked = false) =>
    res.redirect(
      303,
      `${origin}/auth/complete?${code === 'OK' ? `success=1${linked ? '&linked=1' : ''}` : `error=${encodeURIComponent(safeOAuthError(code))}`}`,
    );
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!validProvider(provider)) throw new HttpError(400, 'OAUTH_INVALID', 'Unknown provider');
    const state = req.query.state;
    if (typeof state !== 'string' || !equalSecret(state, req.cookies?.[SOCIAL_COOKIE_NAME]))
      throw new HttpError(400, 'OAUTH_INVALID', 'OAuth state mismatch');
    const attempt = await prisma.socialOauthAttempt.findUnique({ where: { stateHash: socialHash(state) } });
    if (!attempt || attempt.provider !== provider || attempt.expiresAt <= new Date())
      throw new HttpError(400, 'OAUTH_EXPIRED', 'Authorization expired');
    const removed = await prisma.socialOauthAttempt.deleteMany({
      where: { stateHash: attempt.stateHash, expiresAt: { gt: new Date() } },
    });
    res.clearCookie(SOCIAL_COOKIE_NAME, oauthCookieOptions());
    if (removed.count !== 1) throw new HttpError(400, 'OAUTH_EXPIRED', 'Authorization already used');
    if (req.query.error) throw new HttpError(400, 'OAUTH_DENIED', 'Authorization denied');
    if (typeof req.query.code !== 'string' || req.query.code.length > 2000)
      throw new HttpError(400, 'OAUTH_INVALID', 'Missing authorization code');
    const config = socialProviderConfig(provider);
    if (!config) throw new HttpError(400, 'OAUTH_NOT_CONFIGURED', 'Provider not configured');
    const identity = await exchangeIdentity(provider, {
      code: req.query.code,
      verifier: attempt.codeVerifier,
      nonce: attempt.nonce,
      callback: redirectUri(provider),
      clientId: config.id,
      clientSecret: config.secret,
    });
    const session = await completeSocialLogin(identity, attempt.mode === 'link' ? attempt.userId : null);
    setRefreshCookie(res, session.refreshToken, session.expiresAt);
    return finish('OK', attempt.mode === 'link');
  } catch (e) {
    errorCode = e?.code || 'OAUTH_FAILED';
    // Never log provider tokens, authorization codes or identity claims.
    if (errorCode === 'OAUTH_FAILED') console.error('[SOCIAL AUTH]', e?.name || 'ERROR');
    res.clearCookie(SOCIAL_COOKIE_NAME, oauthCookieOptions());
    return finish(errorCode);
  }
});
router.get('/accounts', requireAuth, async (req, res) =>
  res.json({ success: true, data: await listSocialAccounts(req.user.id) }),
);
router.delete('/accounts/:provider', requireAuthOrigin, requireAuth, async (req, res) => {
  if (!validProvider(req.params.provider)) throw new HttpError(400, 'INVALID_PROVIDER', 'Unknown provider');
  res.json({ success: true, data: await unlinkSocialAccount(req.user.id, req.params.provider) });
});
export default router;
