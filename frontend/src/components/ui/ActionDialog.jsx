import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

/** Confirmation for destructive / unsaved-change actions. No native browser prompts. */
export default function ActionDialog({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận',
  danger = false,
  name,
  busy = false,
  onClose,
  onConfirm,
}) {
  const ref = useRef(null);
  const [typed, setTyped] = useState('');
  const titleId = useId();
  const descId = useId();
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (open && !element.open) {
      setTyped('');
      element.showModal();
    }
    if (!open && element.open) element.close();
  }, [open]);
  useEffect(() => {
    const element = ref.current;
    return () => {
      if (element?.open) element.close();
    };
  }, []);
  const canConfirm = !busy && (!name || typed.trim() === name);
  const dismiss = () => {
    if (!busy) onClose();
  };
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-panel p-6 text-ink shadow-2xl backdrop:bg-black/75"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          size={22}
          className={danger ? 'shrink-0 text-down' : 'shrink-0 text-warning'}
          aria-hidden="true"
        />
        <h2 id={titleId} className="min-w-0 flex-1 text-lg font-semibold">
          {title}
        </h2>
        <button
          type="button"
          onClick={dismiss}
          disabled={busy}
          aria-label="Đóng hộp thoại"
          className="rounded-lg p-1 text-muted hover:bg-panel-hover hover:text-ink disabled:opacity-50"
        >
          <X size={19} />
        </button>
      </div>
      <p id={descId} className="mt-4 text-sm leading-6 text-muted">
        {description}
      </p>
      {name && (
        <label className="mt-4 block text-sm text-ink">
          Nhập chính xác tên bên dưới để xác nhận:
          <span className="mt-2 block break-all rounded-lg border border-line bg-surface px-3 py-2 font-semibold">
            {name}
          </span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            maxLength={150}
            autoComplete="off"
            spellCheck={false}
            className="mt-2 w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink outline-none focus:border-brand"
            placeholder="Nhập tên xác nhận"
          />
        </label>
      )}
      <div className="mt-5 flex justify-end gap-3">
        <button
          type="button"
          onClick={dismiss}
          disabled={busy}
          className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-panel-hover disabled:opacity-50"
        >
          Hủy
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={!canConfirm}
          className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${danger ? 'bg-down' : 'bg-brand'}`}
        >
          {busy ? 'Đang xử lý...' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
