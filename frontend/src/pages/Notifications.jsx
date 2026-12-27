import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Bell, CheckCheck, CircleAlert, CircleCheck, X } from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import PushSettings from '../components/push/PushSettings';
import TelegramSettings from '../components/notifications/TelegramSettings';
import { useAuth } from '../contexts/AuthContext';
import { createNotificationApi } from '../services/notificationApi';
import { incidentDetailPath } from '../services/incidentApi';
import { getPageCache, putPageCache } from '../lib/pageCache';

const control =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink transition hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-40';
const stamp = (value) => (value ? new Date(value).toLocaleString('vi-VN') : '—');
const incidentStatus = (value) => ({ OPEN: 'Đang diễn ra', RESOLVED: 'Đã xử lý' })[value] ?? 'Chưa xác định';
const notificationText = (item) =>
  item.type === 'OPENED'
    ? 'Monitor phát hiện sự cố: API đã chuyển sang trạng thái gián đoạn.'
    : item.type === 'RESOLVED'
      ? 'Monitor đã phục hồi: API hoạt động trở lại.'
      : item.message || 'Thông báo từ hệ thống.';

export default function Notifications() {
  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const api = useMemo(() => createNotificationApi(apiFetch), [apiFetch]);
  const [filter, setFilter] = useState('ALL');
  const [pages, setPages] = useState(['']);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(
    () => getPageCache(cacheUser, 'notifications:default') ?? { items: [], hasMore: false, nextCursor: null },
  );
  const [unread, setUnread] = useState(() => getPageCache(cacheUser, 'notifications:unread') ?? null);
  const [loaded, setLoaded] = useState(() => getPageCache(cacheUser, 'notifications:default') !== null);
  const [error, setError] = useState('');
  const [busyIds, setBusyIds] = useState([]);
  const [busyAll, setBusyAll] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const requestSequence = useRef(0);
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  const cursor = pages.at(-1);

  useEffect(() => {
    let active = true;
    const requestId = ++requestSequence.current;
    Promise.all([api.list({ isRead: filter, cursor, limit: 20 }), api.unreadCount()])
      .then(([data, count]) => {
        if (!active || requestId !== requestSequence.current) return;
        const next = {
          items: data?.items ?? [],
          hasMore: Boolean(data?.hasMore),
          nextCursor: data?.nextCursor ?? null,
        };
        if (filter === 'ALL' && !cursor) putPageCache(cacheUser, 'notifications:default', next);
        setResult((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
        setUnread(Number(count?.count) || 0);
        putPageCache(cacheUser, 'notifications:unread', Number(count?.count) || 0);
        setError('');
      })
      .catch((e) => {
        if (active && requestId === requestSequence.current)
          setError(e?.message ?? 'Không cập nhật được thông báo.');
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [api, filter, cursor, revision, cacheUser]);

  useEffect(() => {
    const tick = () => {
      if (!document.hidden) refresh();
    };
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    const timer = setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  async function markOne(item) {
    if (item.isRead || busyAll || busyIds.includes(item.id)) return;
    setBusyIds((prev) => [...prev, item.id]);
    try {
      await api.markRead(item.id);
      setResult((prev) => ({
        ...prev,
        items:
          filter === 'false'
            ? prev.items.filter((entry) => entry.id !== item.id)
            : prev.items.map((entry) => (entry.id === item.id ? { ...entry, isRead: true } : entry)),
      }));
      setUnread((count) => Math.max(0, (count ?? 1) - 1));
      setError('');
      window.dispatchEvent(new Event('api-monitor:notifications-changed'));
      refresh();
    } catch (e) {
      setError(e?.message ?? 'Không thể đánh dấu đã đọc.');
    } finally {
      setBusyIds((prev) => prev.filter((id) => id !== item.id));
    }
  }

  async function markAll() {
    if (busyAll || busyIds.length || !unread) return;
    setBusyAll(true);
    try {
      await api.markAllRead();
      setResult((prev) => ({
        ...prev,
        items: filter === 'false' ? [] : prev.items.map((entry) => ({ ...entry, isRead: true })),
      }));
      setUnread(0);
      setPages(['']);
      setError('');
      window.dispatchEvent(new Event('api-monitor:notifications-changed'));
      refresh();
    } catch (e) {
      setError(e?.message ?? 'Không thể đánh dấu tất cả đã đọc.');
    } finally {
      setBusyAll(false);
    }
  }

  return (
    <>
      <PageHeader title="Notifications" />
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <Bell size={20} className="text-brand" /> Trung tâm thông báo
          </h2>
          <button
            type="button"
            className={control}
            disabled={busyAll || busyIds.length > 0 || !unread}
            onClick={markAll}
          >
            <CheckCheck size={16} /> Đánh dấu tất cả đã đọc
          </button>
        </div>
        {error && (
          <p role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
            {error}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-panel p-4">
            <p className="text-xs text-muted">Chưa đọc</p>
            <p className="mt-1 text-2xl font-bold text-brand">{unread ?? '—'}</p>
          </div>
          <div className="rounded-xl border border-line bg-panel p-4">
            <p className="text-xs text-muted">Thông báo đang hiển thị</p>
            <p className="mt-1 text-2xl font-bold text-ink">{loaded ? result.items.length : '—'}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="flex min-w-[190px] flex-col gap-1 text-xs text-muted">
            Trạng thái
            <select
              className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:outline-none focus:ring-0 focus-visible:outline-none"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPages(['']);
              }}
            >
              <option value="ALL">Tất cả thông báo</option>
              <option value="false">Chưa đọc</option>
              <option value="true">Đã đọc</option>
            </select>
          </label>
          {filter !== 'ALL' && (
            <button
              type="button"
              className={control}
              onClick={() => {
                setFilter('ALL');
                setPages(['']);
              }}
            >
              <X size={15} /> Xóa bộ lọc
            </button>
          )}
        </div>
        {!loaded ? (
          <p role="status" className="p-5 text-sm text-muted">
            Đang tải thông báo...
          </p>
        ) : result.items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
            {filter === 'ALL' ? 'Chưa có thông báo nào.' : 'Không có thông báo phù hợp.'}
          </p>
        ) : (
          <div className="space-y-3">
            {result.items.map((item) => {
              const opened = item.type === 'OPENED';
              const StatusIcon = opened ? CircleAlert : CircleCheck;
              return (
                <article
                  key={item.id}
                  className={`rounded-xl border p-4 transition-colors ${item.isRead ? 'border-line bg-panel' : 'border-brand/40 bg-brand/5'}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 gap-3">
                      <StatusIcon
                        size={20}
                        className={`mt-0.5 shrink-0 ${opened ? 'text-down' : 'text-up'}`}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink">
                            {opened ? 'Sự cố mới' : 'Đã phục hồi'}
                          </span>
                          {!item.isRead && (
                            <span className="h-2 w-2 rounded-full bg-brand" aria-label="Chưa đọc" />
                          )}
                        </div>
                        <p className="mt-1 text-sm text-muted">{notificationText(item)}</p>
                        <p className="mt-2 text-xs text-muted">
                          {stamp(item.createdAt)} · {incidentStatus(item.incident?.status)}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link to={incidentDetailPath(item.incidentId)} className={control}>
                        Xem sự cố
                      </Link>
                      {!item.isRead && (
                        <button
                          type="button"
                          className={control}
                          disabled={busyAll || busyIds.includes(item.id)}
                          onClick={() => void markOne(item)}
                        >
                          Đã đọc
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted">Trang {pages.length}</p>
          <div className="flex gap-2">
            <button
              type="button"
              className={control}
              disabled={pages.length < 2}
              onClick={() => setPages((prev) => prev.slice(0, -1))}
            >
              Trước
            </button>
            <button
              type="button"
              className={control}
              disabled={!result.hasMore || !result.nextCursor}
              onClick={() => setPages((prev) => [...prev, result.nextCursor])}
            >
              Tiếp
            </button>
          </div>
        </div>
        <section className="rounded-xl border border-line bg-panel p-4">
          <button
            type="button"
            className="flex w-full items-center justify-between text-left font-semibold text-ink"
            onClick={() => setSettingsOpen((prev) => !prev)}
            aria-expanded={settingsOpen}
          >
            <span>Kênh cảnh báo · Web Push</span>
            <span className="text-sm text-muted">{settingsOpen ? 'Thu gọn −' : 'Cài đặt +'}</span>
          </button>
          {settingsOpen && (
            <div className="mt-4">
              <PushSettings />
            </div>
          )}
        </section>
        <section className="rounded-xl border border-line bg-panel p-4">
          <TelegramSettings />
        </section>
      </div>
    </>
  );
}
