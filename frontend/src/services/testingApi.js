const enc = (x) => encodeURIComponent(x);
export function createTestingApi(apiFetch) {
  const url = '/testing';
  return {
    collections: (search = '', page = 1, runState = 'ALL') =>
      apiFetch(`${url}/collections?${new URLSearchParams({ search, page: String(page), runState })}`),
    getCollection: (id) => apiFetch(`${url}/collections/${enc(id)}`),
    createCollection: (payload) => apiFetch(`${url}/collections`, { method: 'POST', body: payload }),
    updateCollection: (id, payload) =>
      apiFetch(`${url}/collections/${enc(id)}`, { method: 'PATCH', body: payload }),
    deleteCollection: (id) => apiFetch(`${url}/collections/${enc(id)}`, { method: 'DELETE' }),
    run: (id, environmentId = null) =>
      apiFetch(`${url}/collections/${enc(id)}/runs`, { method: 'POST', body: { environmentId } }),
    runs: (id, page = 1) => apiFetch(`${url}/collections/${enc(id)}/runs?page=${page}`),
    getRun: (id) => apiFetch(`${url}/runs/${enc(id)}`),
    cancel: (id) => apiFetch(`${url}/runs/${enc(id)}/cancel`, { method: 'POST', body: {} }),
    report: (id) => apiFetch(`${url}/runs/${enc(id)}/report`),
    compare: (left, right) => apiFetch(`${url}/compare?${new URLSearchParams({ left, right })}`),
  };
}
