// API_MONITOR_V45_SCENARIO_RULES - pure, bounded, no user code execution.
import { createHash, createHmac } from 'node:crypto';
export const MAX_SCENARIO_STEPS = 30,
  MAX_DATA_ROWS = 20,
  MAX_DATA_KEYS = 12;
const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const BAD_KEY = /(?:token|secret|password|passwd|api.?key|auth|credential|cookie|session|private.?key)/i;
const BAD_VALUE = /(?:bearer\s+\S+|sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{15,}|AIza[\w-]{20,})/i;
const PATH = /^[A-Za-z_$][\w$]*(?:\.(?:[A-Za-z_$][\w$]*|\d+))*$/;
export function normalizeRows(rows) {
  if (!Array.isArray(rows) || rows.length > MAX_DATA_ROWS) throw Error('DATASET_ROWS_LIMIT');
  if (!rows.length) return [{}];
  return rows.map((row, i) => {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length > MAX_DATA_KEYS)
      throw Error(`Dòng ${i + 1}: dữ liệu không hợp lệ hoặc quá 12 biến.`);
    const out = Object.create(null);
    for (const [key, value] of Object.entries(row)) {
      if (!KEY.test(key) || ['constructor', 'prototype', '__proto__'].includes(key) || BAD_KEY.test(key))
        throw Error(`Dòng ${i + 1}: tên biến không hợp lệ hoặc có thể chứa bí mật.`);
      if (
        !['string', 'number', 'boolean'].includes(typeof value) ||
        !Number.isFinite(typeof value === 'number' ? value : 0) ||
        String(value).length > 256 ||
        BAD_VALUE.test(String(value))
      )
        throw Error(`Dòng ${i + 1}: giá trị cần là chuỗi/số/boolean tối đa 256 ký tự và không chứa token.`);
      out[key] = String(value);
    }
    return out;
  });
}
export function parseCsv(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 32000) throw Error('CSV quá lớn.');
  let cells = [],
    rows = [],
    v = '',
    quoted = false;
  const raw = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quoted) {
      if (c === '"' && raw[i + 1] === '"') {
        v += '"';
        i++;
      } else if (c === '"') quoted = false;
      else v += c;
    } else if (c === '"') {
      if (v !== '') throw Error('CSV có dấu nháy không hợp lệ.');
      quoted = true;
    } else if (c === ',') {
      cells.push(v);
      v = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && raw[i + 1] === '\n') i++;
      cells.push(v);
      v = '';
      if (cells.some((x) => x !== '')) rows.push(cells);
      cells = [];
    } else v += c;
  }
  if (quoted) throw Error('CSV chưa đóng dấu nháy kép.');
  if (v !== '' || cells.length) {
    cells.push(v);
    rows.push(cells);
  }
  if (!rows.length) return [];
  const headers = rows.shift();
  if (new Set(headers).size !== headers.length || headers.some((h) => !KEY.test(h)))
    throw Error('CSV header phải là tên biến duy nhất, hợp lệ.');
  if (rows.some((r) => r.length !== headers.length)) throw Error('Dữ liệu CSV không khớp số cột header.');
  return normalizeRows(rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i]]))));
}
// A draft stores the editor's incomplete steps as inert JSON; only validated steps can be executed.
export function classifyScenarioSteps(steps) {
  if (!Array.isArray(steps) || steps.length > MAX_SCENARIO_STEPS) throw Error('Scenario tối đa 30 bước.');
  if (steps.length === 0) return { runnable: false, steps: [] };
  try {
    return { runnable: true, steps: normalizeSteps(steps) };
  } catch {
    return {
      runnable: false,
      steps: steps.map((s) => ({
        requestId: s.requestId || '',
        phase: s.phase,
        urlTemplate: s.urlTemplate ?? null,
        extractRules: s.extractRules ?? [],
        workflowPolicy: s.workflowPolicy ?? null,
      })),
    };
  }
}
export function normalizeSteps(steps) {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_SCENARIO_STEPS)
    throw Error('Scenario cần từ 1 đến 30 bước.');
  let prev = -1,
    tests = 0;
  const ranks = { SETUP: 0, TEST: 1, TEARDOWN: 2 };
  const output = steps.map((x, i) => {
    if (
      !x ||
      typeof x !== 'object' ||
      !Object.hasOwn(ranks, x.phase) ||
      !/^[-a-f0-9]{36}$/i.test(x.requestId ?? '')
    )
      throw Error(`Bước ${i + 1}: Request hoặc phase không hợp lệ.`);
    const rank = ranks[x.phase];
    if (rank < prev) throw Error('Thứ tự bắt buộc: Setup → Test → Teardown.');
    prev = rank;
    if (x.phase === 'TEST') tests++;
    if (x.urlTemplate != null && (typeof x.urlTemplate !== 'string' || x.urlTemplate.length > 2048))
      throw Error(`Bước ${i + 1}: URL Template quá dài.`);
    const rules = x.extractRules ?? [];
    if (
      !Array.isArray(rules) ||
      rules.length > 5 ||
      rules.some(
        (v) =>
          !v ||
          !KEY.test(v.name ?? '') ||
          !PATH.test(v.path ?? '') ||
          v.path.split('.').some((k) => ['__proto__', 'constructor', 'prototype'].includes(k)),
      )
    )
      throw Error(`Bước ${i + 1}: Extract Rules không hợp lệ.`);
    return {
      requestId: x.requestId,
      phase: x.phase,
      urlTemplate: x.urlTemplate || null,
      extractRules: rules,
      workflowPolicy: x.workflowPolicy ?? null,
    };
  });
  if (!tests) throw Error('Scenario cần ít nhất một bước TEST.');
  return output;
}
export function stepSnapshot(run, phases) {
  return (run?.steps ?? []).map((s, i) => ({
    position: i,
    phase: phases?.[i] ?? 'TEST',
    requestId: s.requestId,
    status: s.status,
    errorCode: s.errorCode ?? null,
    httpStatus: s.httpStatus ?? null,
    responseTimeMs: s.responseTimeMs ?? null,
  }));
}
export function baselineDiff(base, current) {
  if (!base || !current)
    return {
      comparable: false,
      reason: 'NO_BASELINE',
      newFailures: 0,
      fixed: 0,
      unchangedFailures: 0,
      details: [],
    };
  if (
    base.datasetSignature !== current.datasetSignature ||
    base.definitionSignature !== current.definitionSignature
  )
    return {
      comparable: false,
      reason: 'DEFINITION_OR_DATA_CHANGED',
      newFailures: 0,
      fixed: 0,
      unchangedFailures: 0,
      details: [],
    };
  const key = (s) => `${s.row}:${s.position}:${s.requestId}`;
  const old = new Map((base.steps ?? []).map((x) => [key(x), x]));
  const details = [];
  for (const step of current.steps ?? []) {
    const prev = old.get(key(step));
    if (!prev) continue;
    const oldFail = prev.status === 'FAILED',
      nowFail = step.status === 'FAILED';
    const kind =
      !oldFail && nowFail
        ? 'NEW_FAILURE'
        : oldFail && !nowFail && step.status === 'PASSED'
          ? 'FIXED'
          : oldFail && nowFail
            ? 'UNCHANGED_FAILURE'
            : !oldFail && step.status === 'PASSED'
              ? 'PASSED'
              : 'OTHER';
    details.push({
      row: step.row,
      position: step.position,
      phase: step.phase,
      kind,
      errorCode: step.errorCode ?? null,
    });
  }
  return {
    comparable: true,
    newFailures: details.filter((x) => x.kind === 'NEW_FAILURE').length,
    fixed: details.filter((x) => x.kind === 'FIXED').length,
    unchangedFailures: details.filter((x) => x.kind === 'UNCHANGED_FAILURE').length,
    details,
  };
}
export function flakyCandidates(runs) {
  const grouped = new Map();
  for (const r of runs) {
    if (!r?.snapshot || !['PASSED', 'FAILED'].includes(r.status)) continue;
    for (const step of r.snapshot.steps ?? []) {
      const key = `${r.snapshot.definitionSignature}:${r.snapshot.datasetSignature}:${step.row}:${step.position}:${step.requestId}`;
      const a = grouped.get(key) || [];
      a.push(step.status);
      grouped.set(key, a);
    }
  }
  return [...grouped]
    .filter(
      ([, arr]) =>
        arr.length >= 4 &&
        arr.filter((x) => x === 'PASSED').length >= 2 &&
        arr.filter((x) => x === 'FAILED').length >= 2,
    )
    .map(([key, arr]) => ({
      key,
      observations: arr.length,
      passed: arr.filter((x) => x === 'PASSED').length,
      failed: arr.filter((x) => x === 'FAILED').length,
    }))
    .slice(0, 25);
}
export function signature(parts, key) {
  const text = JSON.stringify(parts);
  return key
    ? createHmac('sha256', key).update(text).digest('hex')
    : createHash('sha256').update(text).digest('hex');
}
