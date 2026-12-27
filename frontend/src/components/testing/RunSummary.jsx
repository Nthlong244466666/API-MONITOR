const statuses = {
  PENDING: 'Chờ chạy',
  RUNNING: 'Đang chạy',
  PASSED: 'Thành công',
  FAILED: 'Thất bại',
  SKIPPED: 'Bỏ qua',
  CANCELLED: 'Đã hủy',
};
const stamp = (d) => (d ? new Date(d).toLocaleString('vi-VN') : '—');
const errors = {
  VARIABLE_MISSING: 'Thiếu biến trong lượt chạy',
  VARIABLE_UNRESOLVED: 'Biến chưa được thay đầy đủ',
  EXTRACTION_NOT_JSON: 'Response không phải JSON',
  EXTRACTION_PATH_MISSING: 'Không tìm thấy đường dẫn JSON',
  EXTRACTION_TYPE_INVALID: 'Giá trị JSON không hợp lệ',
  EXTRACTION_RULE_INVALID: 'Cấu hình trích xuất không hợp lệ',
  EXTRACTION_VALUE_TOO_LONG: 'Giá trị trích xuất quá dài',
  EXTRACTION_BODY_INVALID: 'Response không phù hợp để trích xuất',
  ENVIRONMENT_UNAVAILABLE: 'Môi trường không khả dụng',
  CONDITION_NOT_MET: 'Điều kiện không thỏa, dừng workflow',
  REQUEST_CHANGED: 'Request đã bị thay đổi',
  REQUEST_TIMEOUT: 'Request quá thời gian',
  TIMEOUT: 'Quá thời gian chờ',
  DNS_ERROR: 'Không phân giải được DNS',
  NETWORK_ERROR: 'Lỗi kết nối',
  RESPONSE_TOO_LARGE: 'Phản hồi quá lớn',
  EXECUTION_FAILED: 'Thực thi thất bại',
};
export default function RunSummary({ run }) {
  if (!run) return null;
  const s = run.summary ?? { passed: 0, failed: 0, skipped: 0, canceled: 0, total: 0, completed: 0 };
  return (
    <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-ink">Lượt chạy · {statuses[run.status] || run.status}</h3>
        <span className="text-xs text-muted">{stamp(run.createdAt)}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ['Tổng bước', s.total],
          ['PASS', s.passed],
          ['FAIL', s.failed],
          ['Bỏ qua', s.skipped],
          ['Đã hủy', s.canceled],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-surface p-3">
            <div className="text-xs text-muted">{k}</div>
            <div className="mt-1 text-xl font-semibold text-ink">{v}</div>
          </div>
        ))}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface">
        <div
          className="h-full bg-brand transition-[width]"
          style={{ width: `${s.total ? (s.completed / s.total) * 100 : 0}%` }}
        />
      </div>
      <div className="space-y-2">
        {run.steps?.map((step) => (
          <div key={step.id} className="rounded-lg border border-line p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium text-ink">
                  {step.position + 1}. {step.name}
                </p>
                <p className="text-xs text-muted">
                  {step.method} · HTTP {step.httpStatus ?? '—'} · {step.responseTimeMs ?? '—'} ms ·{' '}
                  {errors[step.errorCode] ?? (step.errorCode || 'Không có lỗi')}
                </p>
              </div>
              <span
                className={
                  step.status === 'PASSED' ? 'text-up' : step.status === 'FAILED' ? 'text-down' : 'text-muted'
                }
              >
                {statuses[step.status] ?? step.status}
              </span>
            </div>
            {step.skipReason && (
              <p className="mt-2 text-xs text-muted">
                Lý do bỏ qua:{' '}
                {{
                  CONDITION_FALSE: 'Điều kiện sai',
                  AFTER_FAILURE: 'Bước trước thất bại',
                  CANCELLED: 'Đã hủy',
                }[step.skipReason] || step.skipReason}
              </p>
            )}
            {Number(step.attempts) > 0 && (
              <details className="mt-2 text-xs text-muted">
                <summary className="cursor-pointer text-brand">
                  Lần thực thi: {step.attempts} {step.attempts > 1 ? '· Có retry' : ''}
                </summary>
                <ol className="mt-2 space-y-1">
                  {(Array.isArray(step.retryLog) ? step.retryLog : []).map((entry, index) => (
                    <li key={index} className="rounded-md border border-line p-2">
                      Lần {entry.attempt} · {entry.status === 'PASSED' ? 'Thành công' : 'Thất bại'} · HTTP{' '}
                      {entry.httpStatus ?? '—'} · {entry.responseTimeMs ?? '—'} ms{' '}
                      {entry.errorCode ? '· ' + (errors[entry.errorCode] || entry.errorCode) : ''}
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {Array.isArray(step.assertions) && step.assertions.length > 0 && (
              <details className="mt-2 text-xs text-muted">
                <summary className="cursor-pointer text-brand">
                  Chi tiết điều kiện ({step.assertions.length})
                </summary>
                <div className="mt-2 space-y-1">
                  {step.assertions.map((a, i) => (
                    <p key={i}>
                      {a.passed ? 'PASS' : 'FAIL'} · {a.type} {a.operator} {a.target ?? ''}
                    </p>
                  ))}
                </div>
              </details>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
