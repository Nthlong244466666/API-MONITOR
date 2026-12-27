// Authenticated apiFetch prepends /api/v1 and unwraps {success,data}.
export function createReportsApi(apiFetch) {
  const base = '/reports';
  const query = (p) =>
    new URLSearchParams(
      Object.fromEntries(
        Object.entries(p)
          .filter(([, v]) => v !== '' && v !== undefined && v !== null)
          .map(([k, v]) => [k, String(v)]),
      ),
    ).toString();
  return {
    collections: () => apiFetch(`${base}/collections`),
    overview: (params) => apiFetch(`${base}/overview?${query(params)}`),
    exportHistory: (params) => apiFetch(`${base}/export/history?${query(params)}`),
    history: (params) => apiFetch(`${base}/history?${query(params)}`),
    detail: (id) => apiFetch(`${base}/runs/${encodeURIComponent(id)}`),
    compare: (left, right) => apiFetch(`${base}/compare?${query({ left, right })}`),
    analyze: (payload) => apiFetch(`${base}/analyze`, { method: 'POST', body: payload }),
  };
}
// In-memory only, keyed by authenticated user; no secrets or persistent storage.
const cache = new Map();
export function getReportsCache(key) {
  return cache.get(key) ?? null;
}
export function setReportsCache(key, value) {
  cache.set(key, value);
  if (cache.size > 90) cache.delete(cache.keys().next().value);
}
