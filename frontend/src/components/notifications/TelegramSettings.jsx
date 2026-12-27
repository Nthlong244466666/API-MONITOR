import { useEffect, useMemo, useState } from 'react';
import { Send, ExternalLink } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { createTelegramApi } from '../../services/telegramApi';
const button =
  'inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink transition hover:bg-panel-hover disabled:opacity-40';
export default function TelegramSettings() {
  const { apiFetch } = useAuth();
  const api = useMemo(() => createTelegramApi(apiFetch), [apiFetch]);
  const [status, setStatus] = useState(null),
    [linkUrl, setLinkUrl] = useState('');
  const [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  async function refresh() {
    setStatus(await api.status());
  }
  useEffect(() => {
    let active = true;
    api
      .status()
      .then((s) => {
        if (active) setStatus(s);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api]);
  useEffect(() => {
    if (!linkUrl || status?.connected) return;
    const tick = setInterval(() => {
      refresh().catch(() => {});
    }, 4000);
    return () => clearInterval(tick);
  }, [linkUrl, status?.connected, api]);
  async function run(action, successMessage) {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      await action();
      await refresh();
      if (successMessage) setMessage(successMessage);
    } catch (e) {
      setError(e.message || 'Không thực hiện được.');
    } finally {
      setLoading(false);
    }
  }
  async function link() {
    await run(async () => {
      const data = await api.link();
      setLinkUrl(data.url);
    }, 'Mở Telegram và gửi /start theo đường dẫn. Kết nối tự cập nhật khi bot xác minh.');
  }
  async function remove() {
    await run(async () => {
      await api.unlink();
      setLinkUrl('');
      setConfirmDisconnect(false);
    }, 'Đã ngắt kết nối Telegram.');
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm text-ink">
        <Send size={18} className="text-brand" /> Telegram Bot
        <span className="ml-auto text-xs text-muted">
          {!status
            ? 'Đang tải...'
            : !status.configured
              ? 'Chưa cấu hình'
              : status.connected
                ? 'Đã kết nối'
                : 'Chưa kết nối'}
        </span>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-down/30 bg-down/10 p-3 text-sm text-down">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-muted">
          {message}
        </p>
      )}
      {!status?.configured ? (
        <p className="text-sm text-muted">
          Để bật Telegram, cấu hình TELEGRAM_BOT_TOKEN và TELEGRAM_BOT_USERNAME trong backend/.env.
        </p>
      ) : !status.connected ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Kết nối bot bằng mã xác minh một lần, không cần nhập Chat ID hay Bot Token trên website.
          </p>
          <button className={button} type="button" disabled={loading} onClick={link}>
            Kết nối Telegram
          </button>
          {linkUrl && (
            <div className="flex flex-wrap gap-3">
              <a
                className="inline-flex items-center gap-1 text-sm text-brand hover:underline"
                href={linkUrl}
                target="_blank"
                rel="noreferrer"
              >
                Mở bot và xác minh <ExternalLink size={15} />
              </a>
              <button
                type="button"
                className={button}
                disabled={loading}
                onClick={() => run(async () => {}, 'Đã cập nhật trạng thái kết nối.')}
              >
                Kiểm tra kết nối
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {[
            ['enabled', 'Bật cảnh báo Telegram'],
            ['notifyOpened', 'Thông báo API DOWN'],
            ['notifyResolved', 'Thông báo API phục hồi'],
          ].map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-3 text-sm text-ink"
            >
              <span>{label}</span>
              <input
                type="checkbox"
                checked={Boolean(status[key])}
                disabled={loading}
                onChange={(e) => run(() => api.update({ [key]: e.target.checked }))}
                className="size-4 accent-brand"
              />
            </label>
          ))}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={button}
              disabled={loading}
              onClick={() => run(() => api.test(), 'Đã gửi tin nhắn kiểm tra.')}
            >
              Gửi tin thử
            </button>
            {confirmDisconnect ? (
              <>
                <button type="button" className={button} disabled={loading} onClick={remove}>
                  Xác nhận ngắt kết nối
                </button>
                <button type="button" className={button} onClick={() => setConfirmDisconnect(false)}>
                  Hủy
                </button>
              </>
            ) : (
              <button
                type="button"
                className={button}
                disabled={loading}
                onClick={() => setConfirmDisconnect(true)}
              >
                Ngắt kết nối
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
