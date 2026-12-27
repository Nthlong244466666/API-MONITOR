import { useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Layers3 } from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import MetricCard from '../components/analytics/MetricCard';
import TimeSeriesChart from '../components/analytics/TimeSeriesChart';
import RecentIncidents from '../components/analytics/RecentIncidents';
import { useAuth } from '../contexts/AuthContext';
import { createAnalyticsApi } from '../services/analyticsApi';
import { getPageCache, putPageCache } from '../lib/pageCache';
import { formatInteger, formatPercent, formatMs, parseDashboardData } from '../services/analyticsFormat';

const ranges = [
  { value: '24h', label: '24 giờ' },
  { value: '7d', label: '7 ngày' },
  { value: '30d', label: '30 ngày' },
];

export default function Dashboard() {
  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const api = useMemo(() => createAnalyticsApi(apiFetch), [apiFetch]);
  const [range, setRange] = useState('7d');
  // Dữ liệu luôn đi kèm range: tránh response 7d xuất hiện khi người dùng đã chọn 24h.
  const [state, setState] = useState(
    () =>
      getPageCache(cacheUser, 'dashboard:7d') ?? {
        range: null,
        data: null,
        signature: null,
        fetchedAt: null,
        error: '',
      },
  );

  useEffect(() => {
    let active = true;
    let busy = false;
    let pendingOnVisible = false;
    let timer = null;

    const cancelSchedule = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };

    // Self-scheduling: chỉ hẹn 5 giây SAU KHI request trước đã hoàn tất.
    const schedule = () => {
      cancelSchedule();
      if (active && !document.hidden)
        timer = setTimeout(() => {
          void load();
        }, 5_000);
    };

    async function load() {
      if (!active || document.hidden || busy) return;
      busy = true;
      cancelSchedule();
      try {
        const [overview, trends, recent] = await Promise.all([
          api.overview(range),
          api.trends(range),
          api.recentIncidents(range, 5),
        ]);
        if (!active) return;
        if (document.hidden) {
          pendingOnVisible = true;
          return;
        }

        const data = parseDashboardData(overview, trends, recent);
        const signature = JSON.stringify(data);
        const fetchedAt = new Date().toISOString();
        putPageCache(cacheUser, `dashboard:${range}`, { range, data, signature, fetchedAt, error: '' });
        setState((prev) => {
          // Không setState lại khi response y hệt: hạn chế re-render và animation vô ích.
          if (prev.range === range && prev.signature === signature && !prev.error) return prev;
          return { range, data, signature, fetchedAt, error: '' };
        });
      } catch (error) {
        if (active && !document.hidden) {
          const message = error?.message || 'Không thể cập nhật dữ liệu. Hệ thống sẽ tự thử lại.';
          setState((prev) => {
            if (prev.range === range && prev.error === message) return prev;
            return {
              range,
              data: prev.range === range ? prev.data : null,
              signature: prev.range === range ? prev.signature : null,
              fetchedAt: prev.range === range ? prev.fetchedAt : null,
              error: message,
            };
          });
        } else if (active) {
          pendingOnVisible = true;
        }
      } finally {
        busy = false;
        if (active && !document.hidden) {
          if (pendingOnVisible) {
            pendingOnVisible = false;
            void load();
          } else {
            schedule();
          }
        }
      }
    }

    const onVisibility = () => {
      cancelSchedule();
      if (document.hidden) return;
      if (busy) pendingOnVisible = true;
      else void load(); // quay lại tab => đồng bộ ngay, không cần chờ 5 giây
    };

    document.addEventListener('visibilitychange', onVisibility);
    void load();
    return () => {
      active = false;
      cancelSchedule();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [api, range]);

  const current = state.range === range ? state.data : null;
  const currentError = state.range === range ? state.error : '';
  const initialLoading = !current && !currentError;
  const overview = current?.overview;
  const points = current?.trends.points ?? [];
  const monitors = overview?.monitors;
  const checks = overview?.checks;
  const incidents = overview?.incidents;
  const primary = [
    {
      label: 'Total Monitors',
      value: formatInteger(monitors?.total),
      detail: monitors
        ? `${formatInteger(monitors.enabled)} đang bật · ${formatInteger(monitors.disabled)} đã tắt`
        : 'Tổng số giám sát',
      icon: Layers3,
      color: 'text-ink',
      accent: 'border-brand/30',
    },
    {
      label: 'APIs Up',
      value: formatInteger(monitors?.up),
      detail: 'API đang được giám sát và hoạt động',
      icon: CheckCircle2,
      color: 'text-up',
      accent: 'border-up/25',
    },
    {
      label: 'APIs Down',
      value: formatInteger(monitors?.down),
      detail: 'API đang được giám sát và gặp lỗi',
      icon: Activity,
      color: 'text-down',
      accent: 'border-down/25',
    },
    {
      label: 'Active Incidents',
      value: formatInteger(incidents?.open),
      detail: 'Sự cố chưa được giải quyết',
      icon: AlertTriangle,
      color: 'text-warning',
      accent: 'border-warning/25',
    },
  ];
  const secondary = [
    {
      label: 'Check Success Rate',
      value: formatPercent(checks?.successRatePercent),
      detail: 'Tỷ lệ lượt kiểm tra thành công (không phải SLA)',
    },
    {
      label: 'Average Latency',
      value: formatMs(checks?.averageResponseTimeMs),
      detail: 'Thời gian phản hồi trung bình',
    },
    {
      label: 'Total Checks',
      value: formatInteger(checks?.total),
      detail: checks
        ? `${formatInteger(checks.passed)} thành công · ${formatInteger(checks.failed)} thất bại`
        : 'Trong khoảng đã chọn',
    },
    {
      label: 'Incidents in Range',
      value: formatInteger(incidents?.openedInRange),
      detail: 'Sự cố phát sinh trong khoảng đã chọn',
    },
  ];

  return (
    <>
      <PageHeader title="Dashboard" description="Tổng quan tình trạng API và hệ thống giám sát" />
      <div className="space-y-5">
        <section
          aria-label="Bộ lọc Dashboard"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel/70 p-3 sm:px-4"
        >
          <div
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-line bg-surface p-1"
            role="group"
            aria-label="Khoảng thời gian thống kê"
          >
            {ranges.map((r) => (
              <button
                key={r.value}
                type="button"
                aria-pressed={range === r.value}
                onClick={() => setRange(r.value)}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-brand ${range === r.value ? 'bg-brand text-white shadow-sm' : 'text-muted hover:bg-panel-hover hover:text-ink'}`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </section>

        {currentError && (
          <section role="alert" className="rounded-xl border border-down/40 bg-down/10 p-4 text-sm text-down">
            <p className="font-semibold">Không tải được dữ liệu thống kê</p>
            <p className="mt-1">{currentError}</p>
            <p className="mt-2">
              {current
                ? 'Vẫn hiển thị số liệu gần nhất; Dashboard sẽ tự thử lại.'
                : 'Kiểm tra Backend, kết nối mạng và phiên đăng nhập. Dashboard sẽ tự thử lại.'}
            </p>
          </section>
        )}

        <section
          aria-label="Chỉ số trạng thái giám sát"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {primary.map((item) => (
            <MetricCard key={item.label} {...item} loading={initialLoading} primary />
          ))}
        </section>

        <section
          aria-label="Chỉ số thống kê"
          className="grid grid-cols-1 gap-3 rounded-2xl border border-line bg-panel/70 p-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {secondary.map((item) => (
            <MetricCard key={item.label} {...item} loading={initialLoading} compact />
          ))}
        </section>

        <section aria-label="Biểu đồ giám sát" className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <TimeSeriesChart
            key={`success-${range}`}
            title="Check Success Rate"
            description="Tỷ lệ lượt kiểm tra API thành công theo thời gian; khoảng trống là lúc không có dữ liệu."
            points={points}
            range={range}
            series={[{ key: 'successRatePercent', label: 'Thành công' }]}
            percent
          />
          <TimeSeriesChart
            key={`latency-${range}`}
            title="Average Response Time"
            description="Độ trễ trung bình theo thời gian, tính bằng mili giây (ms)."
            points={points}
            range={range}
            series={[{ key: 'averageResponseTimeMs', label: 'Phản hồi (ms)' }]}
          />
          <TimeSeriesChart
            key={`volume-${range}`}
            title="Monitor Check Volume"
            description="Số lượt kiểm tra API thành công và thất bại theo từng khoảng."
            points={points}
            range={range}
            series={[
              { key: 'passedChecks', label: 'Thành công' },
              { key: 'failedChecks', label: 'Thất bại' },
            ]}
            integer
          />
          <TimeSeriesChart
            key={`incidents-${range}`}
            title="Incident Trend"
            description="Theo dõi số sự cố mở mới và đã giải quyết theo thời gian."
            points={points}
            range={range}
            series={[
              { key: 'openedIncidents', label: 'Sự cố mới' },
              { key: 'resolvedIncidents', label: 'Đã giải quyết' },
            ]}
            integer
          />
        </section>
        <RecentIncidents incidents={current?.recent.items ?? []} loading={initialLoading} />
        <p className="text-xs text-muted">
          24 giờ: nhóm theo giờ · 7 ngày: nhóm mỗi 6 giờ · 30 ngày: nhóm theo ngày. Mốc thống kê được tính
          theo UTC.
        </p>
      </div>
    </>
  );
}
