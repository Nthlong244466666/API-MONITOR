import { authRequest } from './authService';
export const socialProviders = ['google', 'github'];
export const getSocialProviders = () => authRequest('/social/providers', { method: 'GET' });
export async function startSocialSignIn(provider) {
  const data = await authRequest(`/social/${provider}/start`, { body: { mode: 'login' } });
  window.location.assign(data.url);
}
export function createSocialAuthApi(apiFetch) {
  return {
    accounts: () => apiFetch('/auth/social/accounts'),
    startLink: async (provider) => {
      const data = await apiFetch(`/auth/social/${provider}/start`, {
        method: 'POST',
        headers: { 'X-API-Monitor-Client': 'web' },
        body: { mode: 'link' },
      });
      window.location.assign(data.url);
    },
    unlink: (provider) =>
      apiFetch(`/auth/social/accounts/${provider}`, {
        method: 'DELETE',
        headers: { 'X-API-Monitor-Client': 'web' },
      }),
  };
}
