import { createHash, randomBytes } from 'node:crypto';
export const linkCode = () => randomBytes(24).toString('base64url');
export const linkHash = (code) => createHash('sha256').update(code).digest('hex');
export function parseStartMessage(update) {
  const m = update?.message;
  if (
    m?.chat?.type !== 'private' ||
    !Number.isSafeInteger(m.chat.id) ||
    m.chat.id <= 0 ||
    m.from?.id !== m.chat.id
  )
    return null;
  const match = /^\/start(?:@[a-zA-Z0-9_]{5,32})?\s+([a-zA-Z0-9_-]{32})\s*$/.exec(m.text || '');
  if (!match) return null;
  return { code: match[1], chatId: String(m.chat.id), telegramUserId: String(m.from.id) };
}
export function notificationMessageText(notice) {
  const name = String(notice?.incident?.monitor?.name || 'API Monitor')
    .slice(0, 120)
    .replace(/[\r\n\t]/g, ' ');
  const time = new Date(notice.createdAt).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  return notice.type === 'OPENED'
    ? `API MONITOR · SỰ CỐ MỚI\nMonitor: ${name}\nTrạng thái: DOWN\nThời gian: ${time}\nMở API Monitor để xem chi tiết.`
    : `API MONITOR · ĐÃ PHỤC HỒI\nMonitor: ${name}\nTrạng thái: UP\nThời gian: ${time}\nMở API Monitor để xem chi tiết.`;
}
export const retryMs = (attempts) => Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, attempts - 1));
