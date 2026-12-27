import { prisma } from '../lib/prisma.js';
import { HttpError } from '../utils/HttpError.js';
import { linkCode, linkHash } from '../lib/telegramRules.js';

export function telegramConfig() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const username = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '')?.trim();
  return /^\d+:[a-zA-Z0-9_-]{30,}$/.test(token || '') && /^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(username || '')
    ? { token, username }
    : null;
}
export async function telegramCall(method, body = {}, { timeout = 8000 } = {}) {
  const config = telegramConfig();
  if (!config) throw new HttpError(400, 'TELEGRAM_NOT_CONFIGURED', 'Telegram Bot chưa được cấu hình.');
  const response = await fetch(`https://api.telegram.org/bot${config.token}/${method}`, {
    method: 'POST',
    signal: AbortSignal.timeout(timeout),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) {
    const err = new Error('TELEGRAM_DELIVERY_FAILED');
    err.statusCode = response.status;
    err.retryAfter = Number(data?.parameters?.retry_after) || 0;
    throw err;
  }
  return data.result;
}
export async function connectionStatus(userId) {
  const c = await prisma.telegramConnection.findUnique({
    where: { userId },
    select: { enabled: true, notifyOpened: true, notifyResolved: true, updatedAt: true },
  });
  return {
    configured: Boolean(telegramConfig()),
    connected: Boolean(c),
    botUsername: telegramConfig()?.username || null,
    enabled: c?.enabled ?? false,
    notifyOpened: c?.notifyOpened ?? true,
    notifyResolved: c?.notifyResolved ?? true,
    updatedAt: c?.updatedAt ?? null,
  };
}
export async function startLink(userId) {
  const config = telegramConfig();
  if (!config) throw new HttpError(400, 'TELEGRAM_NOT_CONFIGURED', 'Telegram Bot chưa cấu hình.');
  const code = linkCode();
  await prisma.telegramLinkChallenge.deleteMany({ where: { userId } });
  await prisma.telegramLinkChallenge.create({
    data: { codeHash: linkHash(code), userId, expiresAt: new Date(Date.now() + 10 * 60_000) },
  });
  return { url: `https://t.me/${config.username}?start=${code}`, expiresInSeconds: 600 };
}
export async function consumeLink(update) {
  const { parseStartMessage } = await import('../lib/telegramRules.js');
  const start = parseStartMessage(update);
  if (!start) return false;
  const challenge = await prisma.telegramLinkChallenge.findUnique({
    where: { codeHash: linkHash(start.code) },
  });
  if (!challenge || challenge.expiresAt <= new Date()) return false;
  const consumed = await prisma.telegramLinkChallenge.deleteMany({
    where: { codeHash: challenge.codeHash, expiresAt: { gt: new Date() } },
  });
  if (!consumed.count) return false;
  try {
    await prisma.telegramConnection.upsert({
      where: { userId: challenge.userId },
      create: { userId: challenge.userId, chatId: start.chatId, telegramUserId: start.telegramUserId },
      update: { chatId: start.chatId, telegramUserId: start.telegramUserId, enabled: true },
    });
  } catch (err) {
    if (err?.code === 'P2002') return false; // Chat already belongs to another account.
    throw err;
  }
  return true;
}
export async function updateConnection(userId, options) {
  const update = await prisma.telegramConnection.updateMany({ where: { userId }, data: options });
  if (!update.count) throw new HttpError(404, 'TELEGRAM_NOT_LINKED', 'Chưa kết nối Telegram.');
  return connectionStatus(userId);
}
export async function removeConnection(userId) {
  await prisma.telegramConnection.deleteMany({ where: { userId } });
  await prisma.telegramLinkChallenge.deleteMany({ where: { userId } });
  return { disconnected: true };
}
export async function testTelegram(userId) {
  const c = await prisma.telegramConnection.findUnique({ where: { userId } });
  if (!c || !c.enabled)
    throw new HttpError(400, 'TELEGRAM_NOT_CONNECTED', 'Kết nối và bật Telegram trước khi gửi thử.');
  try {
    await telegramCall('sendMessage', {
      chat_id: c.chatId,
      text: 'API Monitor · Kết nối Telegram đã hoạt động. Đây là tin nhắn kiểm tra.',
    });
  } catch {
    throw new HttpError(
      400,
      'TELEGRAM_SEND_FAILED',
      'Gửi tin thất bại. Hãy mở bot và kiểm tra kết nối Internet.',
    );
  }
  return { sent: true };
}
export async function queueTelegramForNotification(tx, userId, notificationId, type) {
  const connection = await tx.telegramConnection.findUnique({
    where: { userId },
    select: { id: true, enabled: true, notifyOpened: true, notifyResolved: true },
  });
  if (!connection?.enabled) return;
  if ((type === 'OPENED' && !connection.notifyOpened) || (type === 'RESOLVED' && !connection.notifyResolved))
    return;
  await tx.telegramDelivery.create({ data: { notificationId, connectionId: connection.id } });
}
