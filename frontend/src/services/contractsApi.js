export function createContractsApi(apiFetch) {
  const root = '/contracts',
    id = (x) => encodeURIComponent(x);
  return {
    list: (projectId) => apiFetch(`${root}?projectId=${id(projectId)}`),
    get: (contractId) => apiFetch(`${root}/${id(contractId)}`),
    create: (body) => apiFetch(root, { method: 'POST', body }),
    update: (contractId, body) => apiFetch(`${root}/${id(contractId)}`, { method: 'PATCH', body }),
    remove: (contractId) => apiFetch(`${root}/${id(contractId)}`, { method: 'DELETE' }),
    bind: (contractId, requestId) =>
      apiFetch(`${root}/${id(contractId)}/bind`, { method: 'POST', body: { requestId } }),
    unbind: (contractId, requestId) =>
      apiFetch(`${root}/${id(contractId)}/bind/${id(requestId)}`, { method: 'DELETE' }),
    checks: (contractId) => apiFetch(`${root}/${id(contractId)}/checks`),
    compare: (left, right) => apiFetch(`${root}/compare?left=${id(left)}&right=${id(right)}`),
    aiReview: (contractId) => apiFetch(`${root}/${id(contractId)}/review-ai`, { method: 'POST', body: {} }),
    aiGenerate: (projectId, description) =>
      apiFetch(`${root}/generate-ai`, { method: 'POST', body: { projectId, description } }),
    validateSample: (contractId, body) =>
      apiFetch(`${root}/${id(contractId)}/validate`, { method: 'POST', body }),
    summary: () => apiFetch(`${root}/summary`),
  };
}
