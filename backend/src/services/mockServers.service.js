import { prisma } from '../lib/prisma.js';
import { withSerializableTransaction } from '../lib/transaction.js';
import { HttpError } from '../utils/HttpError.js';
// prettier-ignore
import { parseMockUrl, chooseEndpoint, renderTemplate, normalizeRequest, mockUrl, generatedSamplePath } from '../lib/mockEngine.js';
import { setTimeout as delay } from 'node:timers/promises';

const notFound = () => new HttpError(404, 'MOCK_NOT_FOUND', 'Không tìm thấy Mock Server.');
const owned = (userId, id) => ({ id, userId });
const serverSelect = {
  id: true,
  name: true,
  description: true,
  isEnabled: true,
  scenarioState: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { endpoints: true, logs: true } },
};
const endpointSelect = {
  id: true,
  serverId: true,
  name: true,
  method: true,
  pathPattern: true,
  priority: true,
  matchRules: true,
  requireState: true,
  setState: true,
  statusCode: true,
  responseHeaders: true,
  responseBody: true,
  delayMs: true,
  fault: true,
  isEnabled: true,
  createdAt: true,
  updatedAt: true,
};

export async function getServer(userId, id) {
  const item = await prisma.mockServer.findFirst({ where: owned(userId, id), select: serverSelect });
  if (!item) throw notFound();
  return item;
}
export async function listServers(userId) {
  return prisma.mockServer.findMany({
    where: { userId },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    select: serverSelect,
    take: 30,
  });
}
export async function createServer(userId, data) {
  return withSerializableTransaction(async (tx) => {
    const count = await tx.mockServer.count({ where: { userId } });
    if (count >= 20) throw new HttpError(409, 'MOCK_LIMIT', 'Đã đạt giới hạn 20 Mock Server.');
    return tx.mockServer.create({
      data: { userId, name: data.name, description: data.description || '' },
      select: serverSelect,
    });
  });
}
export async function patchServer(userId, id, data) {
  await getServer(userId, id);
  const changes = {};
  for (const field of ['name', 'description', 'isEnabled', 'scenarioState'])
    if (data[field] !== undefined) changes[field] = data[field];
  const updated = await prisma.mockServer.updateMany({ where: owned(userId, id), data: changes });
  if (!updated.count) throw notFound();
  return getServer(userId, id);
}
export async function deleteServer(userId, id, confirmName) {
  const server = await getServer(userId, id);
  if (server.name !== confirmName)
    throw new HttpError(400, 'CONFIRMATION_MISMATCH', 'Tên xác nhận không khớp.');
  await prisma.mockServer.deleteMany({ where: owned(userId, id) });
  return { deleted: true };
}
export async function listEndpoints(userId, serverId) {
  await getServer(userId, serverId);
  return prisma.mockEndpoint.findMany({
    where: { serverId },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: endpointSelect,
    take: 80,
  });
}
export async function saveEndpoint(userId, serverId, data, endpointId = null) {
  await getServer(userId, serverId);
  if (endpointId) {
    const updated = await prisma.mockEndpoint.updateMany({ where: { id: endpointId, serverId }, data });
    if (!updated.count) throw new HttpError(404, 'MOCK_ENDPOINT_NOT_FOUND', 'Không tìm thấy Mock Endpoint.');
    return prisma.mockEndpoint.findFirst({ where: { id: endpointId, serverId }, select: endpointSelect });
  }
  return withSerializableTransaction(async (tx) => {
    const count = await tx.mockEndpoint.count({ where: { serverId } });
    if (count >= 60)
      throw new HttpError(409, 'MOCK_ENDPOINT_LIMIT', 'Một Mock Server chỉ có tối đa 60 Endpoint.');
    return tx.mockEndpoint.create({ data: { serverId, ...data }, select: endpointSelect });
  });
}
export async function deleteEndpoint(userId, serverId, endpointId) {
  await getServer(userId, serverId);
  const result = await prisma.mockEndpoint.deleteMany({ where: { id: endpointId, serverId } });
  if (!result.count) throw new HttpError(404, 'MOCK_ENDPOINT_NOT_FOUND', 'Không tìm thấy Mock Endpoint.');
  return { deleted: true };
}
export async function listLogs(userId, serverId, limit = 50) {
  await getServer(userId, serverId);
  return prisma.mockRequestLog.findMany({
    where: { serverId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    select: {
      id: true,
      method: true,
      routeLabel: true,
      matched: true,
      httpStatus: true,
      responseTimeMs: true,
      errorCode: true,
      createdAt: true,
    },
  });
}
export async function clearLogs(userId, serverId) {
  await getServer(userId, serverId);
  const result = await prisma.mockRequestLog.deleteMany({ where: { serverId } });
  return { deleted: result.count };
}

async function auditMock(serverId, data) {
  // Never store raw request URL, query, headers, body, response, or variable values.
  await prisma.mockRequestLog.create({ data: { serverId, ...data } });
  const old = await prisma.mockRequestLog.findMany({
    where: { serverId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: 200,
    take: 100,
    select: { id: true },
  });
  if (old.length) await prisma.mockRequestLog.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
}

// Private mock dispatch - invoked only for an exact virtual hostname or authenticated Preview.
// This NEVER opens a network socket; owner check uses the actual authenticated userId.
export async function dispatchMockRequest(userId, target, { writeLogs = true } = {}) {
  const parsed = parseMockUrl(target.url);
  if (!parsed) throw new HttpError(422, 'INVALID_MOCK_URL', 'Địa chỉ Mock không hợp lệ.');
  const started = performance.now();
  const request = normalizeRequest(target);
  if (['GET', 'HEAD'].includes(request.method) && target.body != null && String(target.body).length)
    throw Object.assign(new Error('GET/HEAD không hỗ trợ body.'), { code: 'INVALID_REQUEST_CONFIG' });
  const server = await prisma.mockServer.findFirst({
    where: owned(userId, parsed.serverId),
    select: { id: true, isEnabled: true, scenarioState: true },
  });
  if (!server) throw notFound();
  if (!server.isEnabled) throw new HttpError(409, 'MOCK_DISABLED', 'Mock Server đang tắt.');
  const endpoints = await prisma.mockEndpoint.findMany({
    where: { serverId: server.id, isEnabled: true },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: endpointSelect,
    take: 80,
  });
  const found = chooseEndpoint(endpoints, {
    ...request,
    path: parsed.path,
    query: parsed.query,
    scenarioState: server.scenarioState,
  });
  let statusCode = 404,
    responseBody = '{"error":"MOCK_ROUTE_NOT_FOUND"}',
    responseHeaders = { 'content-type': 'application/json; charset=utf-8' },
    errorCode = null;
  const label = found?.endpoint.pathPattern ?? '[UNMATCHED]';
  try {
    if (found) {
      const endpoint = found.endpoint;
      if (endpoint.delayMs) await delay(endpoint.delayMs);
      if (endpoint.fault === 'TIMEOUT') throw Object.assign(new Error('Mock timeout'), { code: 'TIMEOUT' });
      if (endpoint.fault === 'NETWORK')
        throw Object.assign(new Error('Mock network failure'), { code: 'NETWORK_ERROR' });
      statusCode = endpoint.statusCode;
      responseHeaders = { ...endpoint.responseHeaders };
      responseHeaders['content-type'] = responseHeaders['content-type'] || 'application/json; charset=utf-8';
      const rendered = renderTemplate(endpoint.responseBody, {
        params: found.params,
        query: parsed.query,
        body: request.body,
        state: server.scenarioState,
      });
      responseBody = JSON.stringify(rendered);
      if (endpoint.setState && endpoint.setState !== server.scenarioState) {
        // Optimistic update: no global user state or cross-account state leakage.
        const changed = await prisma.mockServer.updateMany({
          where: { id: server.id, scenarioState: server.scenarioState },
          data: { scenarioState: endpoint.setState },
        });
        if (!changed.count)
          throw Object.assign(new Error('Mock scenario changed during request'), {
            code: 'MOCK_STATE_CONFLICT',
          });
      }
    }
  } catch (error) {
    errorCode = ['TIMEOUT', 'NETWORK_ERROR', 'RESPONSE_TOO_LARGE', 'MOCK_STATE_CONFLICT'].includes(
      error?.code,
    )
      ? error.code
      : 'MOCK_EXECUTION_FAILED';
    if (writeLogs)
      await auditMock(server.id, {
        method: request.method,
        routeLabel: label,
        matched: Boolean(found),
        httpStatus: null,
        responseTimeMs: Math.round(performance.now() - started),
        errorCode,
      });
    throw Object.assign(new Error(errorCode), { code: errorCode });
  }
  const responseTimeMs = Math.round(performance.now() - started);
  if (writeLogs)
    await auditMock(server.id, {
      method: request.method,
      routeLabel: label,
      matched: Boolean(found),
      httpStatus: statusCode,
      responseTimeMs,
    });
  return {
    statusCode,
    responseHeaders,
    responseBody: request.method === 'HEAD' ? '' : responseBody,
    responseTimeMs,
  };
}

export async function preview(userId, serverId, input) {
  const path = input.path.startsWith('/') ? input.path : '/' + input.path;
  let url;
  try {
    url = new URL(mockUrl(serverId, path));
  } catch {
    throw new HttpError(400, 'INVALID_PATH', 'Đường dẫn kiểm thử không hợp lệ.');
  }
  // Preview query supplied as a literal query string, not server-side arbitrary URLs.
  if (input.query) url.search = input.query.startsWith('?') ? input.query : '?' + input.query;
  try {
    const result = await dispatchMockRequest(userId, {
      url: url.toString(),
      method: input.method,
      headers: input.headers || {},
      body: input.body ?? null,
    });
    return { ...result, success: result.statusCode >= 200 && result.statusCode < 300 };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    return {
      statusCode: null,
      errorCode: ['TIMEOUT', 'NETWORK_ERROR', 'MOCK_STATE_CONFLICT', 'RESPONSE_TOO_LARGE'].includes(
        error?.code,
      )
        ? error.code
        : 'MOCK_EXECUTION_FAILED',
      responseTimeMs: null,
      success: false,
    };
  }
}

export function exampleUrl(serverId, pattern) {
  return mockUrl(serverId, generatedSamplePath(pattern));
}
