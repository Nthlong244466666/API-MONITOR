import { ArrowUpRight, CircleAlert, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router';
import Card from '../ui/Card';
import { formatDateTime, formatDuration } from '../../services/analyticsFormat';

const isOpen = (status) => status === 'OPEN';

export default function RecentIncidents({ incidents = [], loading = false }) {
  return (
    <Card className="overflow-hidden border-line bg-gradient-to-b from-panel to-surface/80 p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <CircleAlert className="text-warning" size={20} aria-hidden="true" />
            Recent Incidents
          </h2>
          <p className="mt-1 text-xs text-muted">Các sự cố bắt đầu trong khoảng thời gian đang chọn.</p>
        </div>
        <Link
          to="/incidents"
          className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline"
        >
          Xem tất cả <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
      {loading ? (
        <div role="status" className="space-y-3 p-5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-line/50" />
          ))}
        </div>
      ) : incidents.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <CheckCircle2 size={28} className="mx-auto mb-3 text-up" aria-hidden="true" />
          <p className="text-sm font-medium text-ink">Chưa có sự cố mới</p>
          <p className="mt-1 text-xs text-muted">Không có sự cố bắt đầu trong khoảng thời gian đang chọn.</p>
        </div>
      ) : (
        <div className="overflow-x-auto px-3 pb-3 sm:px-5 sm:pb-5">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr className="border-b border-line">
                <th scope="col" className="px-3 py-3 font-medium">
                  Monitor / API
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Trạng thái
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Bắt đầu
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Thời lượng
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Chi tiết
                </th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((item) => (
                <tr
                  key={item.id}
                  className="border-b border-line/70 transition-colors last:border-0 hover:bg-panel-hover/60"
                >
                  <td className="px-3 py-3.5">
                    <span className="font-semibold text-ink">{item.monitor?.name ?? 'Monitor'}</span>
                    <p className="max-w-[280px] truncate text-xs text-muted" title={item.reason ?? ''}>
                      {item.reason ?? '—'}
                    </p>
                  </td>
                  <td className="px-3 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${isOpen(item.status) ? 'bg-down/15 text-down' : 'bg-up/15 text-up'}`}
                    >
                      <span
                        className={`size-1.5 rounded-full ${isOpen(item.status) ? 'bg-down' : 'bg-up'}`}
                        aria-hidden="true"
                      />
                      {isOpen(item.status)
                        ? 'Đang xảy ra'
                        : item.status === 'RESOLVED'
                          ? 'Đã khắc phục'
                          : item.status}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5 text-muted">
                    {formatDateTime(item.startedAt)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5 text-muted">
                    {formatDuration(item.startedAt, item.resolvedAt)}
                  </td>
                  <td className="px-3 py-3.5">
                    <Link
                      to={`/incidents/${encodeURIComponent(item.id)}`}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-brand hover:bg-brand/10 hover:underline"
                    >
                      Xem <ArrowUpRight size={14} aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
