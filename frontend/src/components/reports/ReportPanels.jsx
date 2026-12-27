import { Activity, AlertTriangle, CheckCircle2, Clock3, RefreshCw, Sparkles } from 'lucide-react';
export const fmt = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('vi-VN') : '—');
export const stamp = (v) => (v ? new Date(v).toLocaleString('vi-VN') : '—');
export const states = {
  PASSED: 'Thành công',
  FAILED: 'Thất bại',
  CANCELLED: 'Đã hủy',
  PENDING: 'Chờ chạy',
  RUNNING: 'Đang chạy',
  SKIPPED: 'Bỏ qua',
};
export const tone = (s) =>
  s === 'PASSED' ? 'text-up' : s === 'FAILED' ? 'text-down' : s === 'RUNNING' ? 'text-brand' : 'text-muted';
export const meta = [
  { key: 'runs', label: 'Lượt chạy', icon: Activity, unit: '' },
  { key: 'passRate', label: 'Tỷ lệ PASS', icon: CheckCircle2, unit: '%' },
  { key: 'failed', label: 'Lượt FAIL', icon: AlertTriangle, unit: '' },
  { key: 'avgLatencyMs', label: 'Latency trung bình', icon: Clock3, unit: ' ms' },
  { key: 'p95LatencyMs', label: 'Latency P95', icon: Activity, unit: ' ms' },
  { key: 'retries', label: 'Lần thử lại', icon: RefreshCw, unit: '' },
];
export function Metric({ name, value, unit = '', Icon }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-panel p-4">
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        <span>{name}</span>
        <Icon size={16} />
      </div>
      <p className="mt-2 truncate text-2xl font-bold tabular-nums text-ink">
        {fmt(value)}
        {value == null ? '' : unit}
      </p>
    </div>
  );
}
export function Notice({ children, danger = false }) {
  return (
    <p
      role={danger ? 'alert' : 'status'}
      className={`rounded-xl border p-3 text-sm ${danger ? 'border-down/40 bg-down/10 text-down' : 'border-warning/30 bg-warning/10 text-ink'}`}
    >
      {children}
    </p>
  );
}
export function AiResult({ data }) {
  if (!data) return null;
  return (
    <section className="space-y-3 rounded-xl border border-line bg-surface/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles size={18} className="text-brand" />
        <h3 className="font-semibold text-ink">Kết quả phân tích</h3>
        <span className="ml-auto rounded-md border border-line px-2 py-1 text-xs text-muted">
          {data.source === 'gemini' ? `Gemini · ${data.model}` : 'Phân tích quy tắc'}
        </span>
      </div>
      {data.message && <Notice>{data.message}</Notice>}
      {data.diagnosis && (
        <div className="space-y-3 text-sm">
          <p className="whitespace-pre-wrap text-ink">{data.diagnosis.summary}</p>
          <p className="text-xs text-muted">
            Độ tin cậy:{' '}
            {{ LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao' }[data.diagnosis.confidence] ?? 'Chưa xác định'}
          </p>
          {[
            ['Giả thuyết nguyên nhân', data.diagnosis.possibleCauses],
            ['Hướng kiểm tra và cải thiện', data.diagnosis.recommendedActions],
            ['Bằng chứng', data.diagnosis.evidence],
            ['Giới hạn', data.diagnosis.limitations],
          ].map(([title, items]) => (
            <div key={title}>
              <h4 className="font-semibold text-ink">{title}</h4>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
                {items?.map((v, i) => (
                  <li key={i} className="break-words">
                    {v}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {data.rules?.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-ink">Nhận định từ dữ liệu đo</h4>
          {data.rules.map((r, i) => (
            <div key={i} className="rounded-lg border border-line bg-panel p-3">
              <p className="text-sm font-medium text-ink">{r.title}</p>
              <p className="mt-1 text-xs text-muted">{r.description}</p>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-muted">
        AI đưa ra giả thuyết, không tự thay đổi Request hoặc xác nhận nguyên nhân gốc.
      </p>
    </section>
  );
}
export function StepDetail({ run }) {
  if (!run) return null;
  return (
    <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-ink">Chi tiết Run</h3>
        <span className={`text-sm font-semibold ${tone(run.status)}`}>
          {states[run.status] ?? run.status}
        </span>
      </div>
      <p className="text-sm text-muted">
        {run.collectionName} · {stamp(run.createdAt)} · {fmt(run.durationMs)} ms · PASS {run.passed} / FAIL{' '}
        {run.failed}
      </p>
      {run.steps?.map((s) => (
        <div key={s.id} className="rounded-lg border border-line bg-surface/50 p-3 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="break-words font-semibold text-ink">
                {s.position + 1}. {s.name}
              </p>
              <p className="mt-1 text-xs text-muted">
                {s.method} · HTTP {s.httpStatus ?? '—'} · {fmt(s.responseTimeMs)} ms · {fmt(s.attempts)} lần
                thử
              </p>
            </div>
            <span className={`text-xs font-semibold ${tone(s.status)}`}>{states[s.status] ?? s.status}</span>
          </div>
          {s.errorCode && <p className="mt-2 text-xs text-down">Mã lỗi: {s.errorCode}</p>}
          {s.skipReason && <p className="mt-1 text-xs text-muted">Lý do bỏ qua: {s.skipReason}</p>}
          {s.retryLog?.length > 0 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-brand">Lịch sử retry ({s.retryLog.length})</summary>
              <div className="mt-2 space-y-1 text-muted">
                {s.retryLog.map((a, i) => (
                  <p key={i}>
                    Lần {a.attempt ?? i + 1}: HTTP {a.statusCode ?? '—'} · {fmt(a.responseTimeMs)} ms ·{' '}
                    {a.errorCode ?? '—'}
                  </p>
                ))}
              </div>
            </details>
          )}
          {s.assertions?.length > 0 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-brand">Assertions ({s.assertions.length})</summary>
              {s.assertions.map((a, i) => (
                <p key={i} className="mt-1 text-muted">
                  {a.passed ? 'PASS' : 'FAIL'} · {a.type} {a.operator}
                </p>
              ))}
            </details>
          )}
        </div>
      ))}
    </section>
  );
}
