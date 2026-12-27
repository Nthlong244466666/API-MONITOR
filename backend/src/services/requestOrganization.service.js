import { randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma.js';
import { decryptRequestForExecution, encryptedRequestFields } from '../lib/secretsVault.js';
import { HttpError } from '../utils/HttpError.js';

const owned = (userId) => ({ project: { is: { workspace: { is: { ownerId: userId } } } } });
const scoped = (userId, ids) => ({ id: { in: ids }, ...owned(userId) });

export function normalizeTags(input) {
  if (!Array.isArray(input) || input.length > 10)
    throw new HttpError(400, 'INVALID_TAGS', 'At most 10 tags are allowed');
  const tags = input.map((tag) => (typeof tag === 'string' ? tag.trim() : ''));
  if (tags.some((tag) => !/^[\p{L}\p{N} _-]{1,24}$/u.test(tag)))
    throw new HttpError(400, 'INVALID_TAGS', 'Tags must be 1-24 characters');
  const unique = [...new Set(tags)];
  if (unique.length !== tags.length)
    throw new HttpError(400, 'DUPLICATE_TAGS', 'Duplicate tags are not allowed');
  return unique;
}

export async function updateOrganization(userId, requestId, { isFavorite, tags }) {
  const changes = {
    ...(isFavorite !== undefined ? { isFavorite } : {}),
    ...(tags !== undefined ? { tags: normalizeTags(tags) } : {}),
  };
  if (!Object.keys(changes).length) throw new HttpError(400, 'EMPTY_UPDATE', 'Nothing to update');
  const result = await prisma.apiRequest.updateMany({
    where: { id: requestId, ...owned(userId) },
    data: changes,
  });
  if (result.count !== 1) throw new HttpError(404, 'REQUEST_NOT_FOUND', 'Request not found');
  return prisma.apiRequest.findFirst({
    where: { id: requestId, ...owned(userId) },
    select: { id: true, isFavorite: true, tags: true },
  });
}

export async function batchOrganization(userId, { ids, operation, tags }) {
  const rows = await prisma.apiRequest.findMany({
    where: scoped(userId, ids),
    select: { id: true, tags: true },
  });
  if (rows.length !== ids.length)
    throw new HttpError(404, 'REQUEST_NOT_FOUND', 'One or more requests are unavailable');
  if (operation === 'favorite' || operation === 'unfavorite') {
    await prisma.apiRequest.updateMany({
      where: scoped(userId, ids),
      data: { isFavorite: operation === 'favorite' },
    });
  } else {
    const addition = normalizeTags(tags);
    await prisma.$transaction(
      rows.map((row) =>
        prisma.apiRequest.updateMany({
          where: { id: row.id, ...owned(userId) },
          data: { tags: normalizeTags([...new Set([...row.tags, ...addition])]) },
        }),
      ),
    );
  }
  return { updated: rows.length };
}

export async function duplicateRequest(userId, requestId) {
  const source = await prisma.apiRequest.findFirst({
    where: { id: requestId, ...owned(userId) },
    select: {
      id: true,
      projectId: true,
      name: true,
      method: true,
      url: true,
      headers: true,
      body: true,
      tags: true,
      assertions: {
        select: { type: true, operator: true, target: true, expectedValue: true, isEnabled: true },
      },
    },
  });
  if (!source) throw new HttpError(404, 'REQUEST_NOT_FOUND', 'Request not found');
  const newId = randomUUID();
  const plain = decryptRequestForExecution(source);
  const copied = await prisma.apiRequest.create({
    data: {
      id: newId,
      projectId: source.projectId,
      name: `${source.name.slice(0, 140)} (Copy)`,
      method: source.method,
      ...encryptedRequestFields(newId, { url: plain.url, headers: plain.headers, body: plain.body }),
      tags: source.tags,
      isFavorite: false,
      assertions: {
        create: source.assertions.map((a) => ({
          type: a.type,
          operator: a.operator,
          target: a.target,
          ...(a.expectedValue !== null ? { expectedValue: a.expectedValue } : {}),
          isEnabled: a.isEnabled,
        })),
      },
    },
    select: { id: true, projectId: true, name: true },
  });
  return copied;
}

export async function organizationStats(userId, { workspaceId, projectId }) {
  const projectWhere = {
    workspace: { is: { ownerId: userId, ...(workspaceId ? { id: workspaceId } : {}) } },
    ...(projectId ? { id: projectId } : {}),
  };
  const requestWhere = { project: { is: projectWhere } };
  const [projectCount, requestCount, favoriteCount, monitorCount, openIncidentCount, byMethod] =
    await Promise.all([
      prisma.project.count({ where: projectWhere }),
      prisma.apiRequest.count({ where: requestWhere }),
      prisma.apiRequest.count({ where: { ...requestWhere, isFavorite: true } }),
      prisma.monitor.count({ where: { request: { is: requestWhere } } }),
      prisma.incident.count({
        where: { status: 'OPEN', monitor: { is: { request: { is: requestWhere } } } },
      }),
      prisma.apiRequest.groupBy({ by: ['method'], where: requestWhere, _count: { _all: true } }),
    ]);
  return {
    projects: projectCount,
    requests: requestCount,
    favorites: favoriteCount,
    monitors: monitorCount,
    openIncidents: openIncidentCount,
    byMethod: byMethod.map((r) => ({ method: r.method, count: r._count._all })),
  };
}
