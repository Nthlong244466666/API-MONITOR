const enc = (id) => encodeURIComponent(id);
export function createScenariosApi(apiFetch) {
  return {
    list: (projectId) => apiFetch(`/scenarios?projectId=${enc(projectId)}`),
    get: (id) => apiFetch(`/scenarios/${enc(id)}`),
    create: (data) => apiFetch('/scenarios', { method: 'POST', body: data }),
    update: (id, data) => apiFetch(`/scenarios/${enc(id)}`, { method: 'PATCH', body: data }),
    remove: (id) => apiFetch(`/scenarios/${enc(id)}`, { method: 'DELETE' }),
    run: (id, environmentId = null) =>
      apiFetch(`/scenarios/${enc(id)}/run`, { method: 'POST', body: { environmentId } }),
    runDetails: (id) => apiFetch(`/scenarios/runs/${enc(id)}`),
    runs: (id) => apiFetch(`/scenarios/${enc(id)}/runs`),
    cancel: (id) => apiFetch(`/scenarios/runs/${enc(id)}/cancel`, { method: 'POST', body: {} }),
    baseline: (id, runId) => apiFetch(`/scenarios/${enc(id)}/baseline`, { method: 'POST', body: { runId } }),
    analysis: (id) => apiFetch(`/scenarios/${enc(id)}/analysis`),
    report: (id) => apiFetch(`/scenarios/${enc(id)}/report`),
    generate: (projectId, description) =>
      apiFetch('/scenarios/ai/generate', { method: 'POST', body: { projectId, description } }),
    summary: () => apiFetch('/scenarios/summary'),
  };
}
