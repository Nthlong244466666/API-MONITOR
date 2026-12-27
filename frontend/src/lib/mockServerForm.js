import { MOCK_BASE } from '../services/mockServersApi';
export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const failureCodes = { TIMEOUT: 'Timeout (hết thời gian)', NETWORK: 'Network Error (lỗi mạng)' };
export const fresh = () => ({
  name: '',
  method: 'GET',
  pathPattern: '/orders/:id',
  priority: '0',
  matchRules: [],
  requireState: '',
  setState: '',
  statusCode: '200',
  responseHeaders: '{}',
  responseBody: '{\n  "id": "{{params.id}}",\n  "status": "PAID"\n}',
  delayMs: '0',
  fault: '',
  isEnabled: true,
});
export const fromEndpoint = (e) => ({
  id: e.id,
  name: e.name,
  method: e.method,
  pathPattern: e.pathPattern,
  priority: String(e.priority),
  matchRules: (e.matchRules || []).map((x) => ({ ...x })),
  requireState: e.requireState || '',
  setState: e.setState || '',
  statusCode: String(e.statusCode),
  responseHeaders: JSON.stringify(e.responseHeaders ?? {}, null, 2),
  responseBody: JSON.stringify(e.responseBody ?? {}, null, 2),
  delayMs: String(e.delayMs),
  fault: e.fault || '',
  isEnabled: e.isEnabled,
});
export const stamp = (s) => (s ? new Date(s).toLocaleString('vi-VN') : '—');
export const fmtEndpoint = (e) => `${e.method} ${e.pathPattern}`;
export const formatError = (e) => e?.message || 'Có lỗi xảy ra. Vui lòng thử lại.';
export function parseJsonObject(raw, label) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw Error(`${label}: JSON không hợp lệ.`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw Error(`${label}: nhập một JSON object.`);
  return parsed;
}
export function isIntIn(value, min, max) {
  return /^\d+$/.test(String(value).trim()) && Number(value) >= min && Number(value) <= max;
}
export function samplePath(path) {
  return path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '1');
}
export const getUrl = (id, path) => `${MOCK_BASE}/${id}${samplePath(path)}`;
export const tag = (status) =>
  status === null
    ? '—'
    : status >= 200 && status < 300
      ? 'text-emerald-400'
      : status >= 400
        ? 'text-down'
        : 'text-warning';
