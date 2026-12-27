export const MAX_STEPS = 30;
export const MAX_COLLECTIONS = 100;
export const MAX_RUNS_PER_COLLECTION = 200;
export const ACTIVE_RUNS_PER_USER = 1;

export function summarizeSteps(steps) {
  const passed = steps.filter((s) => s.status === 'PASSED').length;
  const failed = steps.filter((s) => s.status === 'FAILED').length;
  const skipped = steps.filter((s) => s.status === 'SKIPPED').length;
  const canceled = steps.filter((s) => s.status === 'CANCELLED').length;
  return {
    total: steps.length,
    passed,
    failed,
    skipped,
    canceled,
    completed: passed + failed + skipped + canceled,
  };
}
export function finalRunStatus(steps, cancelRequested) {
  if (cancelRequested) return 'CANCELLED';
  return steps.some((s) => s.status === 'FAILED') ? 'FAILED' : 'PASSED';
}
export function safeAssertionResults(items) {
  return (Array.isArray(items) ? items : []).slice(0, 30).map((a) => ({
    type: String(a.type ?? '').slice(0, 24),
    operator: String(a.operator ?? '').slice(0, 24),
    target: a.type === 'JSON' ? '[JSON field]' : null,
    passed: Boolean(a.passed),
  }));
}
// Compare by the immutable request identity, not by index: a collection may be
// reordered or have steps added/removed between two runs.
export function compareRuns(a, b) {
  const x = summarizeSteps(a.steps),
    y = summarizeSteps(b.steps);
  const latency = (run) => run.steps.reduce((sum, step) => sum + (step.responseTimeMs ?? 0), 0);
  const before = new Map(a.steps.map((step, index) => [step.requestId ?? `legacy:${index}`, step]));
  const after = new Map(b.steps.map((step, index) => [step.requestId ?? `legacy:${index}`, step]));
  const ids = [...new Set([...before.keys(), ...after.keys()])];
  const steps = ids.map((requestId, i) => {
    const first = before.get(requestId),
      second = after.get(requestId);
    return {
      position: i,
      requestId,
      beforePosition: first?.position ?? null,
      afterPosition: second?.position ?? null,
      name: second?.name ?? first?.name ?? `Bước ${i + 1}`,
      before: first?.status ?? 'NOT_PRESENT',
      after: second?.status ?? 'NOT_PRESENT',
      beforeMs: first?.responseTimeMs ?? null,
      afterMs: second?.responseTimeMs ?? null,
    };
  });
  return {
    first: { id: a.id, status: a.status, ...x, totalLatencyMs: latency(a) },
    second: { id: b.id, status: b.status, ...y, totalLatencyMs: latency(b) },
    delta: {
      passed: y.passed - x.passed,
      failed: y.failed - x.failed,
      totalLatencyMs: latency(b) - latency(a),
    },
    steps,
  };
}
