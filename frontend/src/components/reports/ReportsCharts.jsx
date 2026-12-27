const fmt = (n) => (Number.isFinite(n) ? Number(n).toLocaleString('vi-VN') : '—');
export function TrendLine({
  points = [],
  field = 'passRate',
  title = 'Xu hướng',
  suffix = '%',
  maxValue = null,
}) {
  const values = points.map((x) => (Number.isFinite(x[field]) ? x[field] : null));
  const max = Math.max(1, maxValue ?? Math.ceil(Math.max(...values.filter((v) => v !== null), 1) * 1.18));
  const W = 760,
    H = 225,
    padL = 45,
    padR = 15,
    padT = 20,
    padB = 35;
  const x = (i) => padL + (i / Math.max(1, points.length - 1)) * (W - padL - padR);
  const y = (v) => padT + (1 - Math.min(max, Math.max(0, v)) / max) * (H - padT - padB);
  const paths = [];
  let current = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (current.length) paths.push(current);
      current = [];
    } else current.push([x(i), y(v)]);
  });
  if (current.length) paths.push(current);
  const labelInterval = points.length >= 60 ? 14 : points.length >= 20 ? 5 : 1;
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface/50 p-3">
      <p className="mb-3 text-sm font-semibold text-ink">{title}</p>
      {values.every((v) => v === null) ? (
        <p className="py-16 text-center text-sm text-muted">
          Chưa có dữ liệu trong khoảng thời gian đã chọn.
        </p>
      ) : (
        <svg
          className="h-auto w-full"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${title}, biểu đồ đường với ${points.length} ngày`}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line
                x1={padL}
                y1={y(t * max)}
                x2={W - padR}
                y2={y(t * max)}
                stroke="currentColor"
                className="text-line"
                strokeDasharray="3 6"
              />
              <text
                x={padL - 8}
                y={y(t * max) + 4}
                textAnchor="end"
                fill="currentColor"
                className="text-muted"
                fontSize="11"
              >
                {fmt(Math.round(t * max))}
                {suffix}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            i % labelInterval === 0 || i === points.length - 1 ? (
              <text
                key={i}
                x={x(i)}
                y={H - 13}
                fill="currentColor"
                textAnchor="middle"
                className="text-muted"
                fontSize="11"
              >
                {String(p.date || '').slice(5)}
              </text>
            ) : null,
          )}
          {paths.map((segment, i) => (
            <polyline
              key={i}
              fill="none"
              stroke="#a78bfa"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={segment.map(([a, b]) => `${a.toFixed(2)},${b.toFixed(2)}`).join(' ')}
            />
          ))}
          {values.map((v, i) =>
            v !== null && (points.length <= 14 || i === points.length - 1) ? (
              <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill="#c4b5fd">
                <title>
                  {points[i].date}: {fmt(v)}
                  {suffix}
                </title>
              </circle>
            ) : null,
          )}
        </svg>
      )}
    </div>
  );
}
export function FailureBars({ errors = [] }) {
  const max = Math.max(1, ...errors.map((x) => x.count));
  return (
    <section className="rounded-xl border border-line bg-panel p-4">
      <h3 className="mb-4 text-sm font-semibold text-ink">Phân loại lỗi</h3>
      {errors.length === 0 ? (
        <p className="py-6 text-sm text-muted">Chưa ghi nhận bước thất bại.</p>
      ) : (
        <div className="space-y-3">
          {errors.map((e) => (
            <div key={e.code} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-muted">{e.label}</span>
                <span className="font-semibold text-ink tabular-nums">{fmt(e.count)}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full rounded-full bg-violet-400"
                  style={{ width: `${(e.count / max) * 100}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
