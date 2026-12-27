import { publicUrl, decryptField, containsEncryptedHeaders } from './secretsVault.js';

// Request lists keep query values redacted. An owner-scoped detail read may
// include the full query to make saved Params editable in Request Studio.
export function toPublicRequest(record, { includeQuery = false } = {}) {
  if (!record) return record;
  const { headers, body, ...safe } = record;
  const { url, hasQuery } = publicUrl(record.url, record.id);
  const hasHeaders =
    containsEncryptedHeaders(headers) ||
    (headers !== null &&
      headers !== undefined &&
      typeof headers === 'object' &&
      Object.keys(headers).length > 0);
  return {
    ...safe,
    url: includeQuery ? decryptField(record.url, record.id, 'url') : url,
    hasQuery,
    headers: null,
    body: null,
    hasHeaders,
    hasBody: body !== null && body !== undefined && String(body).length > 0,
  };
}
export function toPublicRequests(records) {
  return records.map(toPublicRequest);
}
