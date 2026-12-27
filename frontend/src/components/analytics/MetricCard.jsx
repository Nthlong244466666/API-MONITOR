import Card from '../ui/Card';

export default function MetricCard({
  label,
  value,
  color = 'text-ink',
  detail,
  loading = false,
  icon: Icon,
  accent = '',
  primary = false,
  compact = false,
}) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className={`font-medium text-muted ${compact ? 'text-xs' : 'text-sm'}`}>{label}</p>
        {Icon && (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Icon size={18} aria-hidden="true" />
          </span>
        )}
      </div>
      <p
        className={`mt-2 truncate font-bold tabular-nums tracking-tight ${primary ? 'text-3xl sm:text-4xl' : compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'} ${color}`}
      >
        {loading ? (
          <span className="inline-block h-8 w-20 animate-pulse rounded bg-line" aria-label="Đang tải" />
        ) : (
          value
        )}
      </p>
      {detail && <p className="mt-2 text-xs leading-relaxed text-muted">{detail}</p>}
    </>
  );

  if (compact) return <div className="min-w-0 rounded-xl bg-surface/50 px-4 py-3">{content}</div>;
  return (
    <Card
      className={`min-w-0 border ${accent || 'border-line'} bg-gradient-to-br from-panel to-surface p-4 transition-colors hover:border-brand/35 sm:p-5`}
    >
      {content}
    </Card>
  );
}
