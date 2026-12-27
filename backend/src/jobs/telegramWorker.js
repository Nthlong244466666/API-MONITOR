import { prisma } from '../lib/prisma.js';
import { telegramConfig, telegramCall, consumeLink } from '../services/telegramAlerts.service.js';
import { notificationMessageText, retryMs } from '../lib/telegramRules.js';

let timer = null;
let busy = false;
let stopping = false;
export async function telegramTick() {
  if (busy || stopping || !telegramConfig()) return;
  busy = true;
  try {
    try {
      const cursor = await prisma.telegramBotCursor.findUnique({ where: { id: 1 } });
      const offset = Number(cursor?.offset ?? 0n);
      const updates = await telegramCall('getUpdates', {
        offset,
        timeout: 0,
        limit: 30,
        allowed_updates: ['message'],
      });
      for (const update of Array.isArray(updates) ? updates : []) {
        // Commit the offset before doing external work to prevent repeated side effects.
        const next = BigInt(update.update_id + 1);
        await prisma.telegramBotCursor.updateMany({
          where: { id: 1, offset: { lt: next } },
          data: { offset: next },
        });
        try {
          if (await consumeLink(update)) {
            await telegramCall('sendMessage', {
              chat_id: update.message.chat.id,
              text: 'API Monitor · Đã kết nối thành công. Bật cảnh báo trong ứng dụng để nhận thông báo.',
            });
          }
        } catch (err) {
          console.error('[TELEGRAM LINK]', err?.code || err?.name || 'ERROR');
        }
      }
    } catch (err) {
      console.error('[TELEGRAM POLLING]', err?.code || err?.name || 'ERROR');
    }
    const now = new Date();
    await prisma.telegramDelivery.updateMany({
      where: { status: 'PROCESSING', lockedAt: { lt: new Date(Date.now() - 90_000) } },
      data: { status: 'PENDING', lockedAt: null },
    });
    const pending = await prisma.telegramDelivery.findMany({
      where: { status: 'PENDING', nextAttemptAt: { lte: now } },
      take: 20,
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    for (const row of pending) {
      const claimed = await prisma.telegramDelivery.updateMany({
        where: { id: row.id, status: 'PENDING', nextAttemptAt: { lte: new Date() } },
        data: { status: 'PROCESSING', lockedAt: new Date() },
      });
      if (!claimed.count) continue;
      const task = await prisma.telegramDelivery.findUnique({
        where: { id: row.id },
        include: {
          connection: true,
          notification: { include: { incident: { include: { monitor: { select: { name: true } } } } } },
        },
      });
      if (!task) continue;
      if (
        !task.connection.enabled ||
        (task.notification.type === 'OPENED' && !task.connection.notifyOpened) ||
        (task.notification.type === 'RESOLVED' && !task.connection.notifyResolved)
      ) {
        await prisma.telegramDelivery.update({
          where: { id: row.id },
          data: { status: 'FAILED', lockedAt: null, lastError: 'CONNECTION_DISABLED' },
        });
        continue;
      }
      const attempt = task.attempts + 1;
      try {
        await telegramCall('sendMessage', {
          chat_id: task.connection.chatId,
          text: notificationMessageText(task.notification),
          disable_web_page_preview: true,
        });
        await prisma.telegramDelivery.update({
          where: { id: row.id },
          data: { status: 'SENT', attempts: attempt, lockedAt: null, lastError: null },
        });
      } catch (err) {
        const terminal = attempt >= 5 || [400, 403, 404].includes(Number(err?.statusCode));
        const delay = Math.max(retryMs(attempt), Number(err?.retryAfter || 0) * 1000);
        await prisma.telegramDelivery.update({
          where: { id: row.id },
          data: {
            status: terminal ? 'FAILED' : 'PENDING',
            attempts: attempt,
            lockedAt: null,
            lastError: `TELEGRAM_HTTP_${Number(err?.statusCode) || 0}`,
            nextAttemptAt: new Date(Date.now() + delay),
          },
        });
      }
    }
  } catch (err) {
    console.error('[TELEGRAM WORKER]', err?.code || err?.name || 'ERROR');
  } finally {
    busy = false;
  }
}
export function startTelegramWorker() {
  if (timer || !telegramConfig()) {
    if (!timer) console.warn('[TELEGRAM] Disabled: missing TELEGRAM_BOT_TOKEN or TELEGRAM_BOT_USERNAME');
    return;
  }
  stopping = false;
  timer = setInterval(() => void telegramTick(), 6000);
  timer.unref?.();
  void telegramTick();
}
export async function stopTelegramWorker() {
  stopping = true;
  if (timer) clearInterval(timer);
  timer = null;
  // One in-flight Telegram API request has a bounded timeout (8 s).
  const until = Date.now() + 9000;
  while (busy && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 100));
}
