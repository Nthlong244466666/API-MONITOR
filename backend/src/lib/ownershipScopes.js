// Prisma `where` scopes, pure and immutable per call. No cross-user caching.
// Relations intentionally use `is`, matching the existing auth checks.
export function projectOwnerScope(userId) {
  return { workspace: { is: { ownerId: userId } } };
}
export function requestOwnerScope(userId) {
  return { project: { is: projectOwnerScope(userId) } };
}
export function monitorOwnerScope(userId) {
  return { request: { is: requestOwnerScope(userId) } };
}
export function incidentOwnerScope(userId) {
  return { monitor: { is: monitorOwnerScope(userId) } };
}
