// v4.1-D: deterministic, side-effect-free test-run analytics. No credentials or bodies.
import { REPORT_PUBLIC_CODES } from './errorCodes.js'; // API_MONITOR_MIN0104
export const REPORT_SAMPLE_LIMIT = 500;
export const REPORT_RANGES = Object.freeze([7, 30, 90]);
const LABELS = {
  TIMEOUT: 'Timeout',
  NETWORK: 'Mạng / DNS',
  HTTP_5XX: 'HTTP 5xx',
  HTTP_4XX: 'HTTP 4xx',
  ASSERTION: 'Assertion',
  CONDITION: 'Điều kiện',
  ENVIRONMENT: 'Environment / biến',
  CONFIG: 'Cấu hình',
  OTHER: 'Khác',
};
export const publicCode = (value) => (REPORT_PUBLIC_CODES.has(value) ? value : value ? 'OTHER' : null);
export const finite = (v) => (Number.isFinite(Number(v)) && v !== null && v !== undefined ? Number(v) : null);
export const round = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10) / 10);
export function percentile(values, percentileValue) {
  const items = values
    .filter((n) => Number.isFinite(n) && n >= 0)
    .slice()
    .sort((a, b) => a - b);
  if (!items.length) return null;
  const idx = (items.length - 1) * percentileValue;
  const lo = Math.floor(idx),
    hi = Math.ceil(idx);
  return round(items[lo] + (items[hi] - items[lo]) * (idx - lo));
}
export function categorizeFailure(step) {
  if (step.status !== 'FAILED') return null;
  const code = publicCode(step.errorCode);
  if (
    step.skipReason === 'CONDITION_FALSE' ||
    code === 'CONDITION_FALSE' ||
    code === 'CONDITION_INVALID' ||
    code === 'CONDITION_NOT_MET'
  )
    return 'CONDITION';
  if (code === 'TIMEOUT') return 'TIMEOUT';
  if (code === 'DNS_ERROR' || code === 'NETWORK_ERROR') return 'NETWORK';
  if (code === 'ENVIRONMENT_UNAVAILABLE' || ['VARIABLE_MISSING', 'VARIABLE_UNRESOLVED'].includes(code))
    return 'ENVIRONMENT';
  if (['INVALID_REQUEST_CONFIG', 'UNSAFE_TARGET', 'REQUEST_CHANGED', 'REQUEST_NOT_FOUND'].includes(code))
    return 'CONFIG';
  if (step.httpStatus >= 500) return 'HTTP_5XX';
  if (step.httpStatus >= 400) return 'HTTP_4XX';
  if (Array.isArray(step.assertions) && step.assertions.some((a) => a.passed === false)) return 'ASSERTION';
  return 'OTHER';
}
function dayUTC(date) {
  return new Date(date).toISOString().slice(0, 10);
}
function duration(run) {
  if (!run.startedAt || !run.finishedAt) return null;
  return Math.max(0, new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime());
}
function safeText(x, max = 120) {
  return typeof x === 'string' ? x.slice(0, max) : '';
}
export function publicRun(run) {
  const steps = run.steps || [];
  const passed = steps.filter((s) => s.status === 'PASSED').length;
  const failed = steps.filter((s) => s.status === 'FAILED').length;
  const skipped = steps.filter((s) => s.status === 'SKIPPED').length;
  return {
    id: run.id,
    collectionId: run.collectionId,
    collectionName: safeText(run.collection?.name || 'Collection'),
    status: run.status,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    durationMs: duration(run),
    passed,
    failed,
    skipped,
    totalSteps: steps.length,
    retryCount: steps.reduce((n, s) => n + Math.max(0, (s.attempts || 0) - 1), 0),
  };
}
export function publicStep(step) {
  return {
    id: step.id,
    position: step.position,
    name: safeText(step.name, 150),
    method: step.method,
    requestId: step.requestId,
    status: step.status,
    httpStatus: Number.isInteger(step.httpStatus) ? step.httpStatus : null,
    responseTimeMs: finite(step.responseTimeMs),
    errorCode: publicCode(step.errorCode),
    attempts: step.attempts || 0,
    skipReason: publicCode(step.skipReason),
    startedAt: step.startedAt,
    finishedAt: step.finishedAt,
    assertions: (Array.isArray(step.assertions) ? step.assertions : []).slice(0, 30).map((a) => ({
      type: ['STATUS', 'JSON', 'LATENCY'].includes(a.type) ? a.type : 'OTHER',
      operator: ['EQ', 'NEQ', 'LT', 'LTE', 'GT', 'GTE', 'EXISTS', 'NOT_EXISTS'].includes(a.operator)
        ? a.operator
        : 'OTHER',
      passed: a.passed === true,
    })),
    retryLog: (Array.isArray(step.retryLog) ? step.retryLog : []).slice(0, 5).map((a) => ({
      attempt: Number.isInteger(a?.attempt) ? a.attempt : null,
      statusCode: Number.isInteger(a?.httpStatus)
        ? a.httpStatus
        : Number.isInteger(a?.statusCode)
          ? a.statusCode
          : null,
      responseTimeMs: finite(a?.responseTimeMs),
      errorCode: publicCode(a?.errorCode),
    })),
  };
}
export function analyzeRuns(runs, { range = 30, now = new Date(), totalMatching = runs.length } = {}) {
  const dayCount = REPORT_RANGES.includes(range) ? range : 30;
  const entries = runs.map(publicRun);
  const statusCounts = { PASSED: 0, FAILED: 0, CANCELLED: 0, RUNNING: 0, PENDING: 0 };
  const byDay = new Map();
  for (let i = dayCount - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    byDay.set(dayUTC(d), {
      date: dayUTC(d),
      passed: 0,
      failed: 0,
      cancelled: 0,
      total: 0,
      passRate: null,
      latencies: [],
    });
  }
  const errors = new Map(),
    requests = new Map(),
    latencies = [];
  let totalSteps = 0,
    failedSteps = 0,
    skippedSteps = 0,
    totalRetries = 0;
  for (const run of runs) {
    statusCounts[run.status] = (statusCounts[run.status] || 0) + 1;
    const day = byDay.get(dayUTC(run.createdAt));
    if (day) {
      day.total++;
      if (run.status === 'PASSED') day.passed++;
      if (run.status === 'FAILED') day.failed++;
      if (run.status === 'CANCELLED') day.cancelled++;
    }
    for (const step of run.steps || []) {
      totalSteps++;
      const latency = finite(step.responseTimeMs);
      if (latency !== null && latency >= 0 && ['PASSED', 'FAILED'].includes(step.status)) {
        latencies.push(latency);
        if (day) day.latencies.push(latency);
      }
      if (step.status === 'FAILED') {
        failedSteps++;
        const category = categorizeFailure(step);
        errors.set(category, (errors.get(category) || 0) + 1);
      }
      if (step.status === 'SKIPPED') skippedSteps++;
      const retries = Math.max(0, (step.attempts || 0) - 1);
      totalRetries += retries;
      if (!step.requestId) continue;
      let r = requests.get(step.requestId);
      if (!r) {
        r = {
          requestId: step.requestId,
          name: safeText(step.name, 150),
          executions: 0,
          passed: 0,
          failed: 0,
          retries: 0,
          latencies: [],
        };
        requests.set(step.requestId, r);
      }
      if (['PASSED', 'FAILED'].includes(step.status)) {
        r.executions++;
        if (step.status === 'PASSED') r.passed++;
        else r.failed++;
        r.retries += retries;
        if (latency !== null && latency >= 0) r.latencies.push(latency);
      }
    }
  }
  const completed = statusCounts.PASSED + statusCounts.FAILED;
  const trends = [...byDay.values()].map(({ latencies: xs, ...d }) => ({
    ...d,
    passRate: d.passed + d.failed ? round((d.passed / (d.passed + d.failed)) * 100) : null,
    avgLatencyMs: xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length) : null,
    p95LatencyMs: percentile(xs, 0.95),
  }));
  const slowest = [...requests.values()]
    .filter((x) => x.latencies.length)
    .map((x) => ({
      requestId: x.requestId,
      name: x.name,
      executions: x.executions,
      passed: x.passed,
      failed: x.failed,
      retries: x.retries,
      avgMs: round(x.latencies.reduce((a, b) => a + b, 0) / x.latencies.length),
      p95Ms: percentile(x.latencies, 0.95),
    }))
    .sort((a, b) => b.avgMs - a.avgMs)
    .slice(0, 10);
  const flaky = [...requests.values()]
    .filter((x) => x.executions >= 3 && x.passed > 0 && x.failed > 0)
    .map((x) => ({
      requestId: x.requestId,
      name: x.name,
      executions: x.executions,
      passed: x.passed,
      failed: x.failed,
      retries: x.retries,
      failRate: round((x.failed / x.executions) * 100),
    }))
    .sort((a, b) => b.failed - a.failed)
    .slice(0, 10);
  const byError = [...errors.entries()]
    .map(([code, count]) => ({ code, label: LABELS[code] || 'Khác', count }))
    .sort((a, b) => b.count - a.count);
  return {
    range: dayCount,
    from: trends[0]?.date,
    to: trends.at(-1)?.date,
    sample: {
      analyzed: runs.length,
      totalMatching,
      truncated: totalMatching > runs.length,
      max: REPORT_SAMPLE_LIMIT,
    },
    summary: {
      runs: runs.length,
      completed,
      passed: statusCounts.PASSED,
      failed: statusCounts.FAILED,
      cancelled: statusCounts.CANCELLED,
      active: (statusCounts.PENDING || 0) + (statusCounts.RUNNING || 0),
      passRate: completed ? round((statusCounts.PASSED / completed) * 100) : null,
      totalSteps,
      failedSteps,
      skippedSteps,
      retries: totalRetries,
      avgLatencyMs: latencies.length ? round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
      p95LatencyMs: percentile(latencies, 0.95),
    },
    trend: trends,
    errors: byError,
    slowest,
    flaky,
    recentRuns: entries.slice(0, 25),
  };
}
// Only aggregate numbers and controlled enums reach the provider. NEVER names, IDs, URLs,
// headers, request bodies, response bodies, environment values or free-text error messages.
export function sanitizedAiContext(report, scope = 'overview') {
  return {
    kind: 'api_test_report',
    scope,
    rangeDays: report.range,
    sample: report.sample,
    summary: report.summary,
    errors: report.errors.map(({ code, count }) => ({ code, count })),
    latencyBuckets: report.slowest
      .slice(0, 8)
      .map(({ executions, passed, failed, retries, avgMs, p95Ms }, index) => ({
        index: index + 1,
        executions,
        passed,
        failed,
        retries,
        avgMs,
        p95Ms,
      })),
    flaky: report.flaky
      .slice(0, 8)
      .map(({ executions, passed, failed, retries, failRate }, index) => ({
        index: index + 1,
        executions,
        passed,
        failed,
        retries,
        failRate,
      })),
    trend: report.trend.map(({ date, passed, failed }) => ({ date, passed, failed })),
    limitations: [
      'Data are sampled when sample.truncated is true',
      'No server logs or distributed traces are available',
      'Do not infer definite root causes',
    ],
  };
}
export function localInsights(report) {
  const a = report.summary,
    items = [];
  if (!a.runs)
    return [
      { kind: 'info', title: 'Chưa có dữ liệu', description: 'Hãy chạy một Collection để tạo báo cáo.' },
    ];
  if (report.sample.truncated)
    items.push({
      kind: 'info',
      title: 'Dữ liệu lấy mẫu',
      description: `Đang phân tích ${report.sample.analyzed}/${report.sample.totalMatching} lượt chạy gần nhất. Các tỷ lệ chỉ đại diện cho mẫu này.`,
    });
  if (a.failed > 0)
    items.push({
      kind: 'warning',
      title: `${a.failed} lượt chạy thất bại`,
      description: 'Mở chi tiết Run để xác nhận nguyên nhân trước khi điều chỉnh cấu hình.',
    });
  if (report.flaky.length)
    items.push({
      kind: 'warning',
      title: `${report.flaky.length} API có kết quả không ổn định`,
      description:
        'Cùng một Request có cả PASS và FAIL trong mẫu. Kiểm tra dữ liệu đầu vào, timeout và phụ thuộc dịch vụ.',
    });
  if (a.retries > 0)
    items.push({
      kind: 'info',
      title: `Có ${a.retries} lần thử lại`,
      description: 'Kiểm tra các bước thường xuyên cần retry; PASS sau retry vẫn cần theo dõi.',
    });
  const worst = report.errors[0];
  if (worst)
    items.push({
      kind: 'info',
      title: `Nhóm lỗi nhiều nhất: ${worst.label}`,
      description: `Ghi nhận ${worst.count} bước. Đây là phân loại dựa trên mã lỗi, không phải kết luận nguyên nhân gốc.`,
    });
  if (
    a.p95LatencyMs !== null &&
    a.avgLatencyMs !== null &&
    a.p95LatencyMs > a.avgLatencyMs * 2.5 &&
    a.p95LatencyMs > 100
  )
    items.push({
      kind: 'info',
      title: 'Độ trễ có đuôi dài',
      description:
        'P95 cao hơn nhiều so với trung bình. Kiểm tra các bước chậm và phân bố thời gian phản hồi.',
    });
  return items.length
    ? items
    : [
        {
          kind: 'success',
          title: 'Chưa phát hiện bất thường nổi bật',
          description: 'Không có lỗi hoặc retry trong mẫu hiện tại. Tiếp tục theo dõi các lượt chạy mới.',
        },
      ];
}
