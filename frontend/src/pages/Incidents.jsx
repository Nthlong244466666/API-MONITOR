import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, X } from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import { useAuth } from '../contexts/AuthContext';
import { createIncidentApi, incidentDetailPath } from '../services/incidentApi';
import { createMonitorApi } from '../services/monitorApi';
import IncidentStatusBadge from '../components/notifications/IncidentStatusBadge';
import { getPageCache, putPageCache } from '../lib/pageCache';

const stamp = (v) => (v ? new Date(v).toLocaleString('vi-VN') : '—');
const explainReason = (reason) => {
  if (!reason) return 'Chưa có thông tin nguyên nhân';
  if (reason === 'MONITOR_FAILURE_THRESHOLD') return 'Số lần kiểm tra thất bại đã đạt ngưỡng cảnh báo';
  return reason.replaceAll('_', ' ');
};
const formatDuration = (start, end, now) => {
  if (!start) return '—';
  const begin = new Date(start).getTime();
  const finish = end ? new Date(end).getTime() : now;
  if (!Number.isFinite(begin) || !Number.isFinite(finish)) return '—';
  const total = Math.max(0, Math.floor((finish - begin) / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (d) return `${d} ngày ${h} giờ`;
  if (h) return `${h} giờ ${m} phút`;
  if (m) return `${m} phút`;
  return `${sec} giây`;
};
const control =
  'rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-line hover:border-brand/50 disabled:opacity-50';
const filterFocus = { outline: 'none', boxShadow: 'none' };
export default function Incidents() {
  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const api = useMemo(() => createIncidentApi(apiFetch), [apiFetch]);
  const monitorApi = useMemo(() => createMonitorApi(apiFetch), [apiFetch]);
  const [monitors, setMonitors] = useState(() => getPageCache(cacheUser, 'monitors:list') ?? []);
  const [monitorLoadError, setMonitorLoadError] = useState('');
  const [status, setStatus] = useState('ALL');
  const [monitorId, setMonitorId] = useState('');
  const [monitorQuery, setMonitorQuery] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [pages, setPages] = useState(['']);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(
    () => getPageCache(cacheUser, 'incidents:default') ?? { items: [], hasMore: false, nextCursor: null },
  );
  const [loaded, setLoaded] = useState(() => getPageCache(cacheUser, 'incidents:default') !== null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  const cursor = pages.at(-1);
  useEffect(() => {
    let active = true;
    api
      .list({ status, monitorId, cursor, limit: 20 })
      .then((data) => {
        if (!active) return;
        setResult((previous) => {
          const next = {
            items: data?.items ?? [],
            hasMore: Boolean(data?.hasMore),
            nextCursor: data?.nextCursor ?? null,
          };
          if (status === 'ALL' && !monitorId && !cursor) putPageCache(cacheUser, 'incidents:default', next);
          return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
        });
        setError('');
      })
      .catch((e) => {
        if (active)
          setError(e?.message ?? 'Không cập nhật được Incidents. Dữ liệu đang hiển thị có thể đã cũ.');
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [api, status, monitorId, cursor, revision, cacheUser]);
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) {
        setNow(Date.now());
        refresh();
      }
    };
    const timer = setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh]);
  useEffect(() => {
    let active = true;
    monitorApi
      .list()
      .then((data) => {
        if (!active) return;
        setMonitors(Array.isArray(data) ? data : []);
        putPageCache(cacheUser, 'monitors:list', Array.isArray(data) ? data : []);
        setMonitorLoadError('');
      })
      .catch(() => {
        if (active) setMonitorLoadError('Không tải được danh sách Monitor.');
      });
    return () => {
      active = false;
    };
  }, [monitorApi]);
  function changeStatus(value) {
    setStatus(value);
    setPages(['']);
  }
  function changeMonitor(value) {
    setMonitorId(value);
    setPages(['']);
  }
  function clearFilters() {
    setStatus('ALL');
    setMonitorId('');
    setMonitorQuery('');
    setPages(['']);
  }
  const openCount = result.items.filter((x) => x.status === 'OPEN').length;
  const visibleMonitors = monitors.filter(
    (m) =>
      m.id === monitorId ||
      m.name.toLocaleLowerCase('vi').includes(monitorQuery.trim().toLocaleLowerCase('vi')),
  );
  return (
    <>
      <PageHeader title="Incidents" />
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
              <AlertTriangle size={20} className="text-down" /> Sự cố API
            </h2>
            <p className="mt-1 text-sm text-muted">
              Sự cố được ghi nhận khi Monitor DOWN và tự chuyển sang đã xử lý khi phục hồi.
            </p>
          </div>
        </div>
        {monitorLoadError && (
          <p role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
            {monitorLoadError}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-line bg-panel p-4">
            <p className="text-xs text-muted">Sự cố hiển thị</p>
            <p className="mt-1 text-2xl font-bold text-ink">{result.items.length}</p>
          </div>
          <div className="rounded-xl border border-line bg-panel p-4">
            <p className="text-xs text-muted">Đang diễn ra</p>
            <p className="mt-1 text-2xl font-bold text-down">{openCount}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted">
            Trạng thái
            <select
              className={control}
              style={filterFocus}
              value={status}
              onChange={(e) => changeStatus(e.target.value)}
            >
              <option value="ALL">Tất cả</option>
              <option value="OPEN">Đang diễn ra</option>
              <option value="RESOLVED">Đã xử lý</option>
            </select>
          </label>
          <div className="flex min-w-[240px] flex-[2] flex-col gap-1 text-xs text-muted">
            <label htmlFor="incident-monitor-search">Tìm Monitor theo tên</label>
            <input
              id="incident-monitor-search"
              className={`${control} w-full min-w-0`}
              style={filterFocus}
              value={monitorQuery}
              onChange={(e) => setMonitorQuery(e.target.value)}
              placeholder="Nhập tên Monitor..."
              aria-label="Tìm Monitor theo tên"
            />
            <select
              className={`${control} w-full min-w-0`}
              style={filterFocus}
              value={monitorId}
              onChange={(e) => changeMonitor(e.target.value)}
              aria-label="Chọn Monitor để lọc sự cố"
            >
              <option value="">Tất cả Monitor</option>
              {visibleMonitors.map((monitor) => (
                <option value={monitor.id} key={monitor.id}>
                  {monitor.name}
                </option>
              ))}
            </select>
          </div>
          {(status !== 'ALL' || monitorId) && (
            <button
              type="button"
              className={`${control} inline-flex items-center gap-1`}
              onClick={clearFilters}
            >
              <X size={15} /> Xóa bộ lọc
            </button>
          )}
        </div>
        {!loaded ? (
          <p role="status" className="p-5 text-sm text-muted">
            Đang tải Incidents...
          </p>
        ) : result.items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
            Chưa có sự cố phù hợp.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-panel text-xs text-muted">
                <tr>
                  <th className="px-4 py-3">Monitor</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Bắt đầu</th>
                  <th className="px-4 py-3">Thời lượng</th>
                  <th className="px-4 py-3">Phục hồi</th>
                  <th className="px-4 py-3">Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((item) => (
                  <tr key={item.id} className="border-t border-line transition-colors hover:bg-panel-hover">
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{item.monitor?.name ?? 'Monitor'}</p>
                      <p className="text-xs text-muted">{explainReason(item.reason)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <IncidentStatusBadge status={item.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted">{stamp(item.startedAt)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted">
                      {formatDuration(item.startedAt, item.resolvedAt, now)}
                      {item.status === 'OPEN' && (
                        <span className="ml-1 text-down" aria-label="Sự cố vẫn đang diễn ra">
                          · đang diễn ra
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted">{stamp(item.resolvedAt)}</td>
                    <td className="px-4 py-3">
                      <Link
                        className="font-semibold text-brand hover:underline"
                        to={incidentDetailPath(item.id)}
                      >
                        Xem
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted">
            Trang {pages.length} · Chỉ thống kê các sự cố đang hiển thị, không phải tổng toàn hệ thống
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={control}
              disabled={pages.length < 2}
              onClick={() => setPages((x) => x.slice(0, -1))}
            >
              Trước
            </button>
            <button
              type="button"
              className={control}
              disabled={!result.hasMore || !result.nextCursor}
              onClick={() => setPages((x) => [...x, result.nextCursor])}
            >
              Tiếp
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
