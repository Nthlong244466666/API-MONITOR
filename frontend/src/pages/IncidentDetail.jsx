import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import { useAuth } from '../contexts/AuthContext';
import { getPageCache, putPageCache, dropPageCache } from '../lib/pageCache';
import { createIncidentApi } from '../services/incidentApi';
import IncidentStatusBadge from '../components/notifications/IncidentStatusBadge';
import IncidentAiPanel from '../components/ai/IncidentAiPanel';

const stamp = (value) => (value ? new Date(value).toLocaleString('vi-VN') : '—');
const reasonLabels = {
  MONITOR_FAILURE_THRESHOLD: 'Monitor đạt ngưỡng kiểm tra thất bại',
};
const statusLabels = { UP: 'Hoạt động', DOWN: 'Gián đoạn', UNKNOWN: 'Chưa xác định' };

function durationText(startedAt, endedAt, now) {
  if (!startedAt) return '—';
  const start = new Date(startedAt).getTime();
  const end = endedAt ? new Date(endedAt).getTime() : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '—';
  let seconds = Math.max(0, Math.floor((end - start) / 1000));
  const days = Math.floor(seconds / 86400);
  seconds %= 86400;
  const hours = Math.floor(seconds / 3600);
  seconds %= 3600;
  const minutes = Math.floor(seconds / 60);
  seconds %= 60;
  if (days) return `${days} ngày ${hours} giờ`;
  if (hours) return `${hours} giờ ${minutes} phút`;
  if (minutes) return `${minutes} phút ${seconds} giây`;
  return `${seconds} giây`;
}

export default function IncidentDetail() {
  const { incidentId } = useParams();
  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const api = useMemo(() => createIncidentApi(apiFetch), [apiFetch]);
  const [item, setItem] = useState(() => getPageCache(cacheUser, 'incident:detail:' + incidentId));
  const [loaded, setLoaded] = useState(() =>
    Boolean(getPageCache(cacheUser, 'incident:detail:' + incidentId)),
  );
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    let inFlight = false;
    async function load() {
      if (!active || inFlight || document.hidden) return;
      inFlight = true;
      try {
        const next = await api.get(incidentId);
        if (!active) return;
        putPageCache(cacheUser, 'incident:detail:' + incidentId, next);
        setItem((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
        setError('');
      } catch (e) {
        if (active) setError(e?.message ?? 'Không cập nhật được chi tiết sự cố.');
      } finally {
        inFlight = false;
        if (active) setLoaded(true);
      }
    }
    void load();
    const timer = setInterval(() => {
      void load();
    }, 30_000);
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [api, incidentId, cacheUser]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      <PageHeader title="Chi tiết sự cố" />
      <div className="space-y-5">
        <Link to="/incidents" className="inline-flex items-center gap-2 text-sm text-muted hover:text-brand">
          <ArrowLeft size={16} /> Quay lại Sự cố
        </Link>
        {error && (
          <p role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
            {error}
          </p>
        )}
        {!loaded && !item && <p className="text-sm text-muted">Đang tải chi tiết sự cố...</p>}
        {loaded && !item && !error && <p className="text-sm text-muted">Không tìm thấy thông tin sự cố.</p>}
        {item && (
          <section className="space-y-5 rounded-xl border border-line bg-panel p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-ink">{item.monitor?.name ?? 'Monitor'}</h2>
                <p className="mt-1 text-xs text-muted">Mã sự cố: {item.id}</p>
              </div>
              <IncidentStatusBadge status={item.status} />
            </div>
            <div className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted">Nguyên nhân ghi nhận</p>
                <p className="mt-1 font-semibold text-ink">
                  {reasonLabels[item.reason] ?? item.reason ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted">Trạng thái Monitor hiện tại</p>
                <p className="mt-1 font-semibold text-ink">
                  {item.monitor?.isEnabled === false
                    ? 'Đã tắt'
                    : (statusLabels[item.monitor?.status] ?? 'Chưa xác định')}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted">Bắt đầu</p>
                <p className="mt-1 text-ink">{stamp(item.startedAt)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">Phục hồi</p>
                <p className="mt-1 text-ink">{stamp(item.resolvedAt)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">Thời lượng sự cố</p>
                <p className="mt-1 text-ink">
                  {durationText(item.startedAt, item.resolvedAt, now)}
                  {!item.resolvedAt && item.status === 'OPEN' ? ' · Đang diễn ra' : ''}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted">Mã Monitor</p>
                <p className="mt-1 break-all text-ink">{item.monitorId}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <Link
                to={`/monitors/${encodeURIComponent(item.monitorId)}`}
                className="rounded-lg border border-line px-3 py-2 text-sm text-brand hover:bg-panel-hover"
              >
                Xem Monitor
              </Link>
            </div>
          </section>
        )}
        {item && <IncidentAiPanel key={item.id} incidentId={item.id} />}
      </div>
    </>
  );
}
