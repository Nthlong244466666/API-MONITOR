// API Monitor: in-memory per-account navigation snapshots. No disk/sessionStorage persistence.
const accounts = new Map();
const LIMIT_PER_ACCOUNT = 40;
export function getPageCache(account, key) {
  if (!account) return null;
  const bucket = accounts.get(String(account));
  return bucket?.get(key) ?? null;
}
export function putPageCache(account, key, value) {
  if (!account) return;
  const id = String(account);
  let bucket = accounts.get(id);
  if (!bucket) {
    bucket = new Map();
    accounts.set(id, bucket);
  }
  if (bucket.has(key)) bucket.delete(key);
  bucket.set(key, value);
  while (bucket.size > LIMIT_PER_ACCOUNT) bucket.delete(bucket.keys().next().value);
}
export function dropPageCache(account, key) {
  if (account) accounts.get(String(account))?.delete(key);
}
export function clearPageCache(account) {
  if (account) accounts.delete(String(account));
  else accounts.clear();
}
