import Button from '../ui/Button';
export default function TriggerDialog({
  title,
  message,
  confirmLabel = 'Xác nhận',
  danger = false,
  onConfirm,
  onCancel,
}) {
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md space-y-4 rounded-xl border border-line bg-panel p-5 shadow-xl"
      >
        <h3 className="font-semibold text-ink">{title}</h3>
        <p className="text-sm leading-6 text-muted">{message}</p>
        <div className="flex justify-end gap-2">
          <Button preset="scenarios" type="button" onClick={onCancel}>
            Hủy
          </Button>
          <Button
            preset="scenarios"
            tone="primary"
            unstyled={danger}
            className={danger ? 'rounded-lg bg-down px-4 py-2 text-sm font-semibold text-white' : ''}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </section>
    </div>
  );
}
