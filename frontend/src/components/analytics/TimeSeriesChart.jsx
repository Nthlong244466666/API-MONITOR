import { useEffect, useId, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import Card from '../ui/Card';
import {
  bucketLabel,
  finiteNumber,
  formatInteger,
  formatMs,
  formatPercent,
} from '../../services/analyticsFormat';

const WIDTH = 920;
const HEIGHT = 278;
const LEFT = 62;
const RIGHT = 20;
const TOP = 20;
const BOTTOM = 46;
const SERIES_COLORS = {
  successRatePercent: '#a78bfa',
  averageResponseTimeMs: '#b084fa',
  passedChecks: '#2dd4bf',
  failedChecks: '#fb7185',
  openedIncidents: '#fb7185',
  resolvedIncidents: '#34d399',
};
const ANIMATABLE = Object.keys(SERIES_COLORS);
const isMetric = (key) => key === 'successRatePercent' || key === 'averageResponseTimeMs';
const displayValue = (key, value) =>
  key === 'successRatePercent'
    ? formatPercent(value)
    : key === 'averageResponseTimeMs'
      ? formatMs(value)
      : formatInteger(value);

// Chỉ animate nếu dữ liệu THỰC SỰ thay đổi và các time buckets giữ nguyên.
// Không chạy một animation mới sau mỗi lượt polling nếu dữ liệu giống hệt.
function useChartPoints(points) {
  const [display, setDisplay] = useState(points);
  const latestTarget = useRef(points);
  const displayRef = useRef(points);
  useEffect(() => {
    const prior = latestTarget.current;
    latestTarget.current = points;
    const sameBuckets =
      prior.length > 0 &&
      prior.length === points.length &&
      prior.every((p, i) => p.timestamp === points[i].timestamp);
    const changed =
      !sameBuckets ||
      prior.some(
        (p, i) =>
          ANIMATABLE.some((key) => p[key] !== points[i][key]) || p.totalChecks !== points[i].totalChecks,
      );
    if (!changed) return undefined;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (!sameBuckets || reduced || document.hidden) {
      const frame = requestAnimationFrame(() => {
        displayRef.current = points;
        setDisplay(points);
      });
      return () => cancelAnimationFrame(frame);
    }

    const start = displayRef.current;
    const startedAt = performance.now();
    let frame;
    const animate = (now) => {
      const fraction = Math.min(1, (now - startedAt) / 480);
      const progress = 1 - (1 - fraction) ** 3;
      const updated = points.map((point, i) => {
        const result = { ...point };
        ANIMATABLE.forEach((key) => {
          const from = start[i]?.[key];
          const to = point[key];
          if (
            typeof from === 'number' &&
            Number.isFinite(from) &&
            typeof to === 'number' &&
            Number.isFinite(to)
          ) {
            result[key] = from + (to - from) * progress;
          }
        });
        return result;
      });
      displayRef.current = updated;
      setDisplay(updated);
      if (fraction < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [points]);
  return display;
}

function getSegments(points, key, xFor, yFor) {
  const segments = [];
  let segment = [];
  points.forEach((point, index) => {
    const value = finiteNumber(point[key]);
    const valid = value !== null && (!isMetric(key) || Number(point.totalChecks) > 0);
    if (valid) segment.push([xFor(index), yFor(value)]);
    else if (segment.length) {
      segments.push(segment);
      segment = [];
    }
  });
  if (segment.length) segments.push(segment);
  return segments;
}

// Đường cong cubic Bézier qua CHÍNH CÁC ĐIỂM THẬT; không nối qua time bucket thiếu dữ liệu.
// Giới hạn control points giữa hai đầu đoạn để tránh đường cong vượt khỏi khoảng số liệu.
function asPath(segment) {
  if (!segment.length) return '';
  const fmt = (v) => v.toFixed(2);
  const path = [`M${fmt(segment[0][0])},${fmt(segment[0][1])}`];
  for (let i = 0; i < segment.length - 1; i += 1) {
    const [x1, y1] = segment[i];
    const [x2, y2] = segment[i + 1];
    const prev = segment[Math.max(0, i - 1)];
    const next = segment[Math.min(segment.length - 1, i + 2)];
    const dx = (x2 - x1) / 3;
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const clamp = (y) => Math.max(minY, Math.min(maxY, y));
    const c1y = clamp(y1 + (y2 - prev[1]) / 6);
    const c2y = clamp(y2 - (next[1] - y1) / 6);
    path.push(`C${fmt(x1 + dx)},${fmt(c1y)} ${fmt(x2 - dx)},${fmt(c2y)} ${fmt(x2)},${fmt(y2)}`);
  }
  return path.join(' ');
}

export default function TimeSeriesChart({
  title,
  description,
  points = [],
  range,
  series,
  percent = false,
  integer = false,
}) {
  const [selected, setSelected] = useState(null);
  const displayed = useChartPoints(points);
  const chartId = useId().replaceAll(':', '');
  const values = displayed.flatMap((point) =>
    series.map((item) => finiteNumber(point[item.key])).filter((value) => value !== null),
  );
  const hasData = series.some((item) =>
    displayed.some(
      (point) =>
        finiteNumber(point[item.key]) !== null && (!isMetric(item.key) || Number(point.totalChecks) > 0),
    ),
  );
  const rawMax = Math.max(0, ...values);
  const maxY = percent
    ? 100
    : integer
      ? Math.max(1, Math.ceil(rawMax * 1.12))
      : Math.max(1, Math.ceil(rawMax * 1.15));
  const xFor = (index) =>
    LEFT +
    (displayed.length < 2
      ? (WIDTH - LEFT - RIGHT) / 2
      : (index * (WIDTH - LEFT - RIGHT)) / (displayed.length - 1));
  const yFor = (value) => TOP + (1 - value / maxY) * (HEIGHT - TOP - BOTTOM);
  const selectedPoint = selected !== null ? displayed[selected] : null;
  const labelIndexes = displayed.length
    ? [...new Set([0, Math.floor((displayed.length - 1) / 2), displayed.length - 1])]
    : [];

  return (
    <Card className="group relative min-w-0 overflow-hidden border-line/90 bg-gradient-to-b from-panel to-surface/80 p-4 transition-colors hover:border-brand/30 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">{description}</p>
        </div>
        <span
          title={description}
          aria-label={description}
          className="shrink-0 rounded-lg p-1.5 text-muted/70"
        >
          <Info size={16} />
        </span>
      </div>
      <div className="mt-4 flex min-h-5 flex-wrap gap-4" aria-label="Chú giải biểu đồ">
        {series.map((item) => (
          <span key={item.key} className="inline-flex items-center gap-2 text-xs text-muted">
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: SERIES_COLORS[item.key] ?? '#8b5cf6' }}
            />
            {item.label}
          </span>
        ))}
      </div>
      {hasData ? (
        <div className="relative mt-3">
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="block w-full"
            role="img"
            aria-label={`${title}: biểu đồ xu hướng theo thời gian`}
          >
            <defs>
              {series.map((item) => (
                <linearGradient id={`${chartId}-${item.key}`} key={item.key} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={SERIES_COLORS[item.key] ?? '#8b5cf6'} stopOpacity="0.23" />
                  <stop offset="100%" stopColor={SERIES_COLORS[item.key] ?? '#8b5cf6'} stopOpacity="0.015" />
                </linearGradient>
              ))}
            </defs>
            {Array.from({ length: 5 }, (_, index) => {
              const value = (maxY * (4 - index)) / 4;
              const y = yFor(value);
              return (
                <g key={index}>
                  <line
                    x1={LEFT}
                    x2={WIDTH - RIGHT}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity="0.10"
                    strokeDasharray={index === 4 ? undefined : '3 5'}
                  />
                  <text
                    x={LEFT - 12}
                    y={y + 5}
                    fontSize="12"
                    textAnchor="end"
                    fill="currentColor"
                    opacity="0.65"
                  >
                    {percent ? `${Math.round(value)}%` : integer ? Math.round(value) : formatInteger(value)}
                  </text>
                </g>
              );
            })}
            {labelIndexes.map((index, labelIndex) => (
              <text
                key={index}
                x={xFor(index)}
                y={HEIGHT - 14}
                textAnchor={
                  labelIndex === 0 ? 'start' : labelIndex === labelIndexes.length - 1 ? 'end' : 'middle'
                }
                fontSize="12"
                fill="currentColor"
                opacity="0.66"
              >
                {bucketLabel(displayed[index].timestamp, range)}
              </text>
            ))}
            {series.map((item) => {
              const segments = getSegments(displayed, item.key, xFor, yFor);
              const color = SERIES_COLORS[item.key] ?? '#8b5cf6';
              return segments.map((segment, segmentIndex) => {
                const path = asPath(segment);
                const baseline = yFor(0);
                const area =
                  segment.length > 1
                    ? `${path} L${segment.at(-1)[0].toFixed(2)},${baseline.toFixed(2)} L${segment[0][0].toFixed(2)},${baseline.toFixed(2)} Z`
                    : null;
                return (
                  <g key={`${item.key}-${segmentIndex}`}>
                    {area && <path d={area} fill={`url(#${chartId}-${item.key})`} />}
                    {segment.length > 1 ? (
                      <path
                        d={path}
                        fill="none"
                        stroke={color}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : (
                      <circle cx={segment[0][0]} cy={segment[0][1]} r="4" fill={color} />
                    )}
                  </g>
                );
              });
            })}
            {selectedPoint && (
              <line
                x1={xFor(selected)}
                y1={TOP}
                x2={xFor(selected)}
                y2={HEIGHT - BOTTOM}
                stroke="currentColor"
                strokeOpacity="0.35"
                strokeDasharray="4 6"
              />
            )}
            {displayed.map((point, index) => (
              <rect
                key={point.timestamp ?? index}
                x={Math.max(LEFT, xFor(index) - 14)}
                y={TOP}
                width="28"
                height={HEIGHT - TOP - BOTTOM}
                fill="transparent"
                tabIndex="0"
                aria-label={`${bucketLabel(point.timestamp, range)}; ${series.map((item) => `${item.label}: ${displayValue(item.key, point[item.key])}`).join('; ')}`}
                onMouseEnter={() => setSelected(index)}
                onMouseLeave={() => setSelected(null)}
                onFocus={() => setSelected(index)}
                onBlur={() => setSelected(null)}
              />
            ))}
          </svg>
          {selectedPoint && (
            <div
              className="pointer-events-none absolute right-2 top-2 z-10 rounded-xl border border-line bg-panel/95 px-3 py-2 text-xs shadow-xl"
              role="status"
            >
              <p className="font-semibold text-ink">{bucketLabel(selectedPoint.timestamp, range)}</p>
              {series.map((item) => (
                <p key={item.key} className="mt-1 text-muted">
                  {item.label}:{' '}
                  <strong className="text-ink">{displayValue(item.key, selectedPoint[item.key])}</strong>
                </p>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 flex h-[224px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-surface/40 px-4 text-center">
          <p className="text-sm font-medium text-ink">Chưa có dữ liệu trong khoảng này</p>
          <p className="text-xs text-muted">Khi Monitor bắt đầu kiểm tra API, biểu đồ sẽ tự cập nhật.</p>
        </div>
      )}
    </Card>
  );
}
