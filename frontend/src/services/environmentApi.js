const enc = encodeURIComponent;
export function createEnvironmentApi(apiFetch) {
  const base = '/environments';
  return {
    list: () => apiFetch(base),
    create: (payload) => apiFetch(base, { method: 'POST', body: payload }),
    update: (id, payload) => apiFetch(`${base}/${enc(id)}`, { method: 'PATCH', body: payload }),
    remove: (id) => apiFetch(`${base}/${enc(id)}`, { method: 'DELETE' }),
    variables: (id) => apiFetch(`${base}/${enc(id)}/variables`),
    saveVariable: (id, payload) => apiFetch(`${base}/${enc(id)}/variables`, { method: 'PUT', body: payload }),
    deleteVariable: (id, name) => apiFetch(`${base}/${enc(id)}/variables/${enc(name)}`, { method: 'DELETE' }),
  };
}
