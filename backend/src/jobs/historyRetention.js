// DEBT-06: opt-in, bounded retention with atomic delete-and-aggregate operations.
// Does not delete anything unless the owner explicitly enables it after DB backup
// and applies migration 20261225010000_history_daily_summaries.
import { prisma } from '../lib/prisma.js';

export const MIN_RETENTION_DAYS = 120; // Dashboards support up to 90 days.
const DEFAULT_DAYS = 120;
const DEFAULT_BATCH = 1000;
const DEFAULT_ROUNDS = 32;

function strictInt(raw, fallback, min, max, label) {
  if (raw == null || raw === '') return fallback;
  if (!/^[0-9]+$/.test(String(raw))) throw new Error(`Invalid ${label}`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`Invalid ${label}`);
  return value;
}
export function retentionConfig(env = process.env) {
  const enabled = env.HISTORY_RETENTION_ENABLED === 'true';
  if (env.HISTORY_RETENTION_ENABLED != null && !['true', 'false'].includes(env.HISTORY_RETENTION_ENABLED))
    throw new Error('HISTORY_RETENTION_ENABLED must be true or false');
  const days = strictInt(
    env.HISTORY_RETENTION_DAYS,
    DEFAULT_DAYS,
    MIN_RETENTION_DAYS,
    3650,
    'HISTORY_RETENTION_DAYS',
  );
  const batch = strictInt(env.HISTORY_RETENTION_BATCH, DEFAULT_BATCH, 50, 5000, 'HISTORY_RETENTION_BATCH');
  const rounds = strictInt(env.HISTORY_RETENTION_ROUNDS, DEFAULT_ROUNDS, 1, 128, 'HISTORY_RETENTION_ROUNDS');
  if (enabled && env.HISTORY_RETENTION_BACKUP_CONFIRMED !== 'true')
    throw new Error('Refusing history deletion without HISTORY_RETENTION_BACKUP_CONFIRMED=true');
  return { enabled, days, batch, rounds };
}

// Both statements are atomic: if the rollup UPSERT fails, DELETE is rolled back.
// FOR UPDATE SKIP LOCKED avoids overlap across backend instances.
export async function archiveMonitorChecks(db, cutoff, batch) {
  const rows = await db.$queryRaw`
    WITH picked AS (
      SELECT id FROM monitor_checks
      WHERE checked_at < ${cutoff}
      ORDER BY checked_at, id LIMIT ${batch}
      FOR UPDATE SKIP LOCKED
    ), removed AS (
      DELETE FROM monitor_checks mc USING picked p WHERE mc.id = p.id
      RETURNING mc.monitor_id, mc.checked_at, mc.is_success, mc.response_time_ms
    ), grouped AS (
      SELECT monitor_id, (checked_at AT TIME ZONE 'UTC')::date AS day,
        count(*)::int AS total_checks,
        count(*) FILTER (WHERE is_success)::int AS passed_checks,
        count(response_time_ms)::int AS latency_count,
        coalesce(sum(response_time_ms), 0)::bigint AS latency_sum_ms
      FROM removed GROUP BY monitor_id, (checked_at AT TIME ZONE 'UTC')::date
    ), stored AS (
      INSERT INTO monitor_check_daily_summaries
        (monitor_id, day, total_checks, passed_checks, latency_count, latency_sum_ms)
      SELECT monitor_id, day, total_checks, passed_checks, latency_count, latency_sum_ms FROM grouped WHERE true
      ON CONFLICT (monitor_id, day) DO UPDATE SET
        total_checks = monitor_check_daily_summaries.total_checks + EXCLUDED.total_checks,
        passed_checks = monitor_check_daily_summaries.passed_checks + EXCLUDED.passed_checks,
        latency_count = monitor_check_daily_summaries.latency_count + EXCLUDED.latency_count,
        latency_sum_ms = monitor_check_daily_summaries.latency_sum_ms + EXCLUDED.latency_sum_ms
      RETURNING 1
    )
    SELECT (SELECT count(*)::int FROM removed) AS "deleted",
           (SELECT count(*)::int FROM stored) AS "summaryDays"
  `;
  return Number(rows[0]?.deleted || 0);
}

export async function archiveRequestExecutions(db, cutoff, batch) {
  const rows = await db.$queryRaw`
    WITH picked AS (
      SELECT id FROM request_executions
      WHERE executed_at < ${cutoff}
      ORDER BY executed_at, id LIMIT ${batch}
      FOR UPDATE SKIP LOCKED
    ), unlinked AS (
      UPDATE test_run_steps trs SET execution_id = NULL
      FROM picked p WHERE trs.execution_id = p.id RETURNING trs.id
    ), removed AS (
      DELETE FROM request_executions re USING picked p WHERE re.id = p.id
      RETURNING re.request_id, re.executed_at, re.is_success, re.response_time_ms
    ), grouped AS (
      SELECT request_id, (executed_at AT TIME ZONE 'UTC')::date AS day,
        count(*)::int AS total_executions,
        count(*) FILTER (WHERE is_success)::int AS passed_executions,
        count(response_time_ms)::int AS latency_count,
        coalesce(sum(response_time_ms), 0)::bigint AS latency_sum_ms
      FROM removed GROUP BY request_id, (executed_at AT TIME ZONE 'UTC')::date
    ), stored AS (
      INSERT INTO request_execution_daily_summaries
        (request_id, day, total_executions, passed_executions, latency_count, latency_sum_ms)
      SELECT request_id, day, total_executions, passed_executions, latency_count, latency_sum_ms FROM grouped WHERE true
      ON CONFLICT (request_id, day) DO UPDATE SET
        total_executions = request_execution_daily_summaries.total_executions + EXCLUDED.total_executions,
        passed_executions = request_execution_daily_summaries.passed_executions + EXCLUDED.passed_executions,
        latency_count = request_execution_daily_summaries.latency_count + EXCLUDED.latency_count,
        latency_sum_ms = request_execution_daily_summaries.latency_sum_ms + EXCLUDED.latency_sum_ms
      RETURNING 1
    )
    SELECT (SELECT count(*)::int FROM removed) AS "deleted",
           (SELECT count(*)::int FROM stored) AS "summaryDays",
           (SELECT count(*)::int FROM unlinked) AS "detachedSteps"
  `;
  return Number(rows[0]?.deleted || 0);
}

export async function historyRetentionPreview(db = prisma, now = new Date(), env = process.env) {
  const { days } = retentionConfig({ ...env, HISTORY_RETENTION_ENABLED: 'false' });
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const [checks, executions] = await Promise.all([
    db.monitorCheck.count({ where: { checkedAt: { lt: cutoff } } }),
    db.requestExecution.count({ where: { executedAt: { lt: cutoff } } }),
  ]);
  return { cutoff: cutoff.toISOString(), monitorChecks: checks, requestExecutions: executions, dryRun: true };
}

let inProgress = false;
export async function cleanupOldHistory(db = prisma, now = new Date(), env = process.env) {
  const options = retentionConfig(env);
  if (!options.enabled) return { skipped: true, reason: 'DISABLED' };
  if (inProgress) return { skipped: true, reason: 'IN_PROGRESS' };
  inProgress = true;
  try {
    // Prevent any irreversible operation until both rollup tables exist.
    const [schema] = await db.$queryRaw`
      SELECT to_regclass('monitor_check_daily_summaries') IS NOT NULL AS "checksReady",
             to_regclass('request_execution_daily_summaries') IS NOT NULL AS "executionsReady"
    `;
    if (!schema?.checksReady || !schema?.executionsReady)
      throw new Error('HISTORY_RETENTION_MIGRATION_MISSING: deploy migration before opt-in cleanup');
    const cutoff = new Date(now.getTime() - options.days * 86_400_000);
    let monitorChecks = 0;
    let requestExecutions = 0;
    for (let i = 0; i < options.rounds; i++) {
      const count = await archiveMonitorChecks(db, cutoff, options.batch);
      monitorChecks += count;
      if (count < options.batch) break;
    }
    for (let i = 0; i < options.rounds; i++) {
      const count = await archiveRequestExecutions(db, cutoff, options.batch);
      requestExecutions += count;
      if (count < options.batch) break;
    }
    return { cutoff: cutoff.toISOString(), monitorChecks, requestExecutions, summarized: true };
  } finally {
    inProgress = false;
  }
}
