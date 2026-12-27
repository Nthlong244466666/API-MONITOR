import { prisma } from '../lib/prisma.js';
import { toPublicRequest } from '../lib/requestPublicView.js';

// Account-scoped catalog. All filters run in PostgreSQL and the response never
// exposes encrypted headers, body or query parameters.
export async function listAccountRequests(
  userId,
  { search, workspaceId, projectId, method, page, limit, sort = 'updatedDesc', favorites = false, tag = '' },
) {
  const where = {
    project: {
      is: {
        workspace: { is: { ownerId: userId, ...(workspaceId ? { id: workspaceId } : {}) } },
        ...(projectId ? { id: projectId } : {}),
      },
    },
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(method ? { method } : {}),
    ...(favorites ? { isFavorite: true } : {}),
    ...(tag ? { tags: { has: tag } } : {}),
  };
  const orders = {
    updatedDesc: { updatedAt: 'desc' },
    updatedAsc: { updatedAt: 'asc' },
    createdDesc: { createdAt: 'desc' },
    createdAsc: { createdAt: 'asc' },
    nameAsc: { name: 'asc' },
    nameDesc: { name: 'desc' },
    favoritesFirst: { isFavorite: 'desc' },
  };
  const results = await prisma.apiRequest.findMany({
    where,
    orderBy: [orders[sort] ?? orders.updatedDesc, { id: 'desc' }],
    skip: (page - 1) * limit,
    take: limit + 1,
    select: {
      id: true,
      projectId: true,
      name: true,
      method: true,
      url: true,
      isFavorite: true,
      tags: true,
      headers: true,
      body: true,
      createdAt: true,
      updatedAt: true,
      project: {
        select: {
          id: true,
          name: true,
          workspace: { select: { id: true, name: true } },
        },
      },
    },
  });
  const hasMore = results.length > limit;
  return {
    items: results.slice(0, limit).map((row) => {
      const { project, ...request } = row;
      return {
        ...toPublicRequest(request),
        isFavorite: request.isFavorite,
        tags: request.tags,
        project: { id: project.id, name: project.name },
        workspace: project.workspace,
      };
    }),
    page,
    hasMore,
  };
}
