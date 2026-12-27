// Gradual shared controls refactor. Presets preserve the existing page styles.
export const controlClasses = Object.freeze({
  testing: Object.freeze({
    button:
      'inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-40',
    input: 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand',
  }),
  scenarios: Object.freeze({
    button:
      'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink transition hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-40',
    primary:
      'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40',
    input:
      'w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-brand',
  }),
  mock: Object.freeze({
    input:
      'w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand',
    button:
      'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-40',
    primary:
      'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40',
  }),
  reports: Object.freeze({
    input:
      'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus-visible:border-brand',
    button:
      'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink transition-colors hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-40',
    primary:
      'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-40',
  }),
});

export function controlClass(kind, preset = 'reports') {
  if (!Object.hasOwn(controlClasses, preset) || !Object.hasOwn(controlClasses[preset], kind))
    throw new Error('Unknown control preset');
  return controlClasses[preset][kind];
}
