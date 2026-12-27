const base = '/mock-servers';
const id = (x) => encodeURIComponent(x);
export const MOCK_BASE = 'https://mock.api-monitor.invalid';
export function createMockServersApi(apiFetch) {
  return {
    list: () => apiFetch(base),
    create: (data) => apiFetch(base, { method: 'POST', body: data }),
    get: (serverId) => apiFetch(`${base}/${id(serverId)}`),
    update: (serverId, data) => apiFetch(`${base}/${id(serverId)}`, { method: 'PATCH', body: data }),
    remove: (serverId, confirmName) =>
      apiFetch(`${base}/${id(serverId)}`, { method: 'DELETE', body: { confirmName } }),
    endpoints: (serverId) => apiFetch(`${base}/${id(serverId)}/endpoints`),
    saveEndpoint: (serverId, data, endpointId) =>
      apiFetch(`${base}/${id(serverId)}/endpoints${endpointId ? '/' + id(endpointId) : ''}`, {
        method: endpointId ? 'PATCH' : 'POST',
        body: data,
      }),
    removeEndpoint: (serverId, endpointId) =>
      apiFetch(`${base}/${id(serverId)}/endpoints/${id(endpointId)}`, { method: 'DELETE' }),
    preview: (serverId, data) => apiFetch(`${base}/${id(serverId)}/preview`, { method: 'POST', body: data }),
    logs: (serverId) => apiFetch(`${base}/${id(serverId)}/logs?limit=50`),
    clearLogs: (serverId) => apiFetch(`${base}/${id(serverId)}/logs`, { method: 'DELETE' }),
    generate: (description) => apiFetch(`${base}/ai/generate`, { method: 'POST', body: { description } }),
  };
}
