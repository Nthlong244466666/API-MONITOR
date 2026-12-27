import { prisma } from '../lib/prisma.js';
import { withSerializableTransaction } from '../lib/transaction.js';
import { HttpError } from '../utils/HttpError.js';
import { encryptVariable, decryptVariable, encryptionReady } from './environmentCrypto.js';

const notFound = () => new HttpError(404, 'ENVIRONMENT_NOT_FOUND', 'Không tìm thấy môi trường.');
const quota = (type, limit) => new HttpError(409, `${type}_LIMIT`, `Đã đạt giới hạn ${limit}.`);
const view = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { variables: true } },
};
const isOwner = (userId, id) => ({ id, userId });

export async function listEnvironments(userId) {
  return {
    items: await prisma.apiEnvironment.findMany({
      where: { userId },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      select: view,
    }),
    encryptionReady: encryptionReady(),
  };
}
export async function createEnvironment(userId, data) {
  try {
    return await withSerializableTransaction(async (tx) => {
      const count = await tx.apiEnvironment.count({ where: { userId } });
      if (count >= 20) throw quota('ENVIRONMENT', 20);
      return tx.apiEnvironment.create({
        data: { userId, name: data.name, description: data.description ?? '' },
        select: view,
      });
    });
  } catch (error) {
    if (error.code === 'P2002') throw new HttpError(409, 'ENVIRONMENT_EXISTS', 'Tên môi trường đã tồn tại.');
    throw error;
  }
}
export async function updateEnvironment(userId, id, data) {
  let count;
  try {
    count = await prisma.apiEnvironment.updateMany({ where: isOwner(userId, id), data });
  } catch (error) {
    if (error?.code === 'P2002') throw new HttpError(409, 'ENVIRONMENT_EXISTS', 'Tên môi trường đã tồn tại.');
    throw error;
  }
  if (!count.count) throw notFound();
  return prisma.apiEnvironment.findFirst({ where: isOwner(userId, id), select: view });
}
export async function deleteEnvironment(userId, id) {
  const result = await prisma.apiEnvironment.deleteMany({ where: isOwner(userId, id) });
  if (!result.count) throw notFound();
  return { deleted: true };
}
export async function listVariables(userId, environmentId) {
  const owned = await prisma.apiEnvironment.findFirst({
    where: isOwner(userId, environmentId),
    select: { id: true },
  });
  if (!owned) throw notFound();
  const items = await prisma.apiEnvironmentVariable.findMany({
    where: { environmentId },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, encryptedValue: true, isSecret: true, createdAt: true, updatedAt: true },
  });
  // Secrets never leave the backend; ordinary values are editable by the authenticated owner.
  return items.map(({ encryptedValue, ...x }) => ({
    ...x,
    value: x.isSecret ? null : decryptVariable(encryptedValue),
    configured: true,
  }));
}
export async function upsertVariable(userId, environmentId, data) {
  if (!encryptionReady())
    throw new HttpError(503, 'ENV_KEY_MISSING', 'Cần cấu hình khóa mã hóa biến môi trường trên backend.');
  const encryptedValue = encryptVariable(data.value);
  return withSerializableTransaction(async (tx) => {
    const env = await tx.apiEnvironment.findFirst({
      where: isOwner(userId, environmentId),
      select: { id: true },
    });
    if (!env) throw notFound();
    const exists = await tx.apiEnvironmentVariable.findUnique({
      where: { environmentId_name: { environmentId, name: data.name } },
      select: { id: true },
    });
    if (!exists && (await tx.apiEnvironmentVariable.count({ where: { environmentId } })) >= 50)
      throw quota('VARIABLE', 50);
    await tx.apiEnvironmentVariable.upsert({
      where: { environmentId_name: { environmentId, name: data.name } },
      create: { environmentId, name: data.name, encryptedValue, isSecret: data.isSecret },
      update: { encryptedValue, isSecret: data.isSecret },
    });
    return { name: data.name, isSecret: data.isSecret, configured: true };
  });
}
export async function removeVariable(userId, environmentId, name) {
  const env = await prisma.apiEnvironment.findFirst({
    where: isOwner(userId, environmentId),
    select: { id: true },
  });
  if (!env) throw notFound();
  const result = await prisma.apiEnvironmentVariable.deleteMany({ where: { environmentId, name } });
  if (!result.count) throw new HttpError(404, 'VARIABLE_NOT_FOUND', 'Không tìm thấy biến.');
  return { deleted: true };
}
