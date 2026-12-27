// Central Gemini transport. Return the original Response so each feature keeps
// its established fallback and public error contract.
const ALLOWED_HOST = 'generativelanguage.googleapis.com';
const MODEL_PATH = /^\/v1beta\/models\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}:generateContent$/;

export function geminiErrorCode(status) {
  if (status === 429) return 'AI_RATE_LIMITED';
  if (status === 401 || status === 403) return 'AI_ACCESS_DENIED';
  if (status === 404) return 'AI_MODEL_UNAVAILABLE';
  return 'AI_PROVIDER_ERROR';
}

export async function geminiFetch(endpoint, options) {
  let address;
  try {
    address = new URL(endpoint);
  } catch {
    throw new TypeError('Invalid Gemini endpoint');
  }
  // Never send an API key to any user-supplied hostname or arbitrary path.
  if (
    address.protocol !== 'https:' ||
    address.hostname !== ALLOWED_HOST ||
    address.port ||
    address.username ||
    address.password ||
    address.search ||
    address.hash ||
    !MODEL_PATH.test(address.pathname) ||
    options?.method !== 'POST'
  ) {
    throw new TypeError('Untrusted Gemini endpoint');
  }
  // Do not change response, timeout, payload or status handling of the caller.
  // Refuse redirects to prevent forwarding a confidential API key elsewhere.
  return fetch(address.toString(), { ...options, redirect: 'error' });
}
