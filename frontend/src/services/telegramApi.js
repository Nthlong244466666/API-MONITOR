export function createTelegramApi(apiFetch) {
  const headers = { 'X-API-Monitor-Client': 'web' };
  return {
    status: () => apiFetch('/telegram/status'),
    link: () => apiFetch('/telegram/link', { method: 'POST', headers, body: {} }),
    update: (settings) => apiFetch('/telegram/settings', { method: 'PATCH', headers, body: settings }),
    test: () => apiFetch('/telegram/test', { method: 'POST', headers, body: {} }),
    unlink: () => apiFetch('/telegram/link', { method: 'DELETE', headers }),
  };
}
