import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { retentionConfig, cleanupOldHistory, historyRetentionPreview, archiveMonitorChecks, archiveRequestExecutions } from '../src/jobs/historyRetention.js';

const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(backend, p), 'utf8');
const allow = { HISTORY_RETENTION_ENABLED:'true', HISTORY_RETENTION_BACKUP_CONFIRMED:'true' };
const blocked = { HISTORY_RETENTION_ENABLED:'false' };

// No data is ever deleted in tests: the Prisma raw tag is replaced with a fake DB.
function fakeRaw(rows) {
  const calls = [];
  const db = { $queryRaw: async (strings, ...args) => {
    const sql = strings.join('?');
    calls.push({ sql, args });
    if (sql.includes('to_regclass')) return [{ checksReady:true, executionsReady:true }];
    return [{ deleted: rows.shift() ?? 0, summaryDays:1 }];
  } };
  return { db, calls };
}

test('DEBT-06: retention is OFF by default, no DB calls', async () => {
  const {db,calls} = fakeRaw([]);
  assert.deepEqual(await cleanupOldHistory(db, new Date(), {}), {skipped:true,reason:'DISABLED'});
  assert.equal(calls.length,0);
});
test('DEBT-06: refuses deletion without explicit database backup acknowledgement', async () => {
  const {db,calls} = fakeRaw([]);
  await assert.rejects(cleanupOldHistory(db,new Date(),{HISTORY_RETENTION_ENABLED:'true'}), /BACKUP_CONFIRMED/);
  assert.equal(calls.length,0);
});
test('DEBT-06: keep 120+ days raw (90 day dashboard stays intact)', () => {
  assert.equal(retentionConfig({}).days,120);
  for(const value of ['0','30','90','119','120.5','-1','NaN','0x7b'])
    assert.throws(()=>retentionConfig({HISTORY_RETENTION_DAYS:value}), /Invalid HISTORY_RETENTION_DAYS/);
  assert.equal(retentionConfig({HISTORY_RETENTION_DAYS:'365'}).days,365);
  assert.throws(()=>retentionConfig({HISTORY_RETENTION_ENABLED:'yes'}), /true or false/);
  assert.throws(()=>retentionConfig({HISTORY_RETENTION_BATCH:'99999'}), /Invalid HISTORY_RETENTION_BATCH/);
});
test('DEBT-06: stops before deletion if migration has not been deployed',async()=>{
  const calls=[];const db={$queryRaw:async(strings)=>{calls.push(strings.join('?'));return [{checksReady:false,executionsReady:true}];}};
  await assert.rejects(cleanupOldHistory(db,new Date(),allow),/MIGRATION_MISSING/);
  assert.equal(calls.length,1);
  assert.doesNotMatch(calls[0],/DELETE FROM/);
});
test('DEBT-06: dry-run counts old rows, preserves database',async()=>{
  const calls=[];const db={
    monitorCheck:{count:async x=>{calls.push(x);return 15;}},
    requestExecution:{count:async x=>{calls.push(x);return 7;}},
  };
  const result=await historyRetentionPreview(db,new Date('2026-12-25T00:00:00Z'),{HISTORY_RETENTION_DAYS:'120'});
  assert.equal(result.monitorChecks,15);assert.equal(result.requestExecutions,7);
  assert.equal(result.cutoff,'2026-08-27T00:00:00.000Z');
  assert.equal(result.dryRun,true);assert.equal(calls.length,2);
});
test('DEBT-06: monitor cleanup deletes and writes rollups atomically with locked rows',async()=>{
  const {db,calls}=fakeRaw([12]);
  const count=await archiveMonitorChecks(db,new Date('2026-08-27'),200);
  assert.equal(count,12);
  const sql=calls[0].sql;
  assert.match(sql,/DELETE FROM monitor_checks/);
  assert.match(sql,/INSERT INTO monitor_check_daily_summaries/);
  assert.match(sql,/ON CONFLICT \(monitor_id, day\) DO UPDATE/);
  assert.match(sql,/FOR UPDATE SKIP LOCKED/);
  assert.match(sql,/sum\(response_time_ms\)/i);
  assert.doesNotMatch(sql,/response_body|response_headers|api_key|token/i);
  assert.equal(calls[0].args[1],200);
});
test('DEBT-06: request cleanup clears old TestRunStep execution links, preserving test run metadata',async()=>{
  const {db,calls}=fakeRaw([1]);
  assert.equal(await archiveRequestExecutions(db,new Date('2026-08-27'),100),1);
  const sql=calls[0].sql;
  assert.match(sql,/UPDATE test_run_steps trs SET execution_id = NULL/);
  assert.match(sql,/DELETE FROM request_executions/);
  assert.match(sql,/INSERT INTO request_execution_daily_summaries/);
  assert.match(sql,/ON CONFLICT \(request_id, day\) DO UPDATE/);
  assert.match(sql,/FOR UPDATE SKIP LOCKED/);
  assert.doesNotMatch(sql,/response_body|response_headers|api_key|token/i);
});
test('DEBT-06: enabled cleanup bounds batch counts and stops when no older rows remain',async()=>{
  let n=0;const calls=[];
  const db={$queryRaw:async (strings,...args)=>{
    const sql=strings.join('?');calls.push(sql);
    if(sql.includes('to_regclass'))return [{checksReady:true,executionsReady:true}];
    n++;return [{deleted:n===1?50:0}];
  }};
  const result=await cleanupOldHistory(db,new Date('2026-12-25'),{...allow,HISTORY_RETENTION_BATCH:'50',HISTORY_RETENTION_ROUNDS:'2'});
  assert.equal(result.monitorChecks,50);assert.equal(result.requestExecutions,0);
  assert.equal(calls.filter(x=>x.includes('DELETE FROM monitor_checks')).length,2);
  assert.equal(calls.filter(x=>x.includes('DELETE FROM request_executions')).length,1);
});
test('DEBT-06: two simultaneous invocations never overlap in one process',async()=>{
  let resolveDb;let entered;const latch=new Promise(r=>{resolveDb=r;});
  const seen=new Promise(r=>{entered=r;});
  const db={$queryRaw:async(strings)=>{
    if(strings.join('?').includes('to_regclass')){entered();await latch;return [{checksReady:true,executionsReady:true}];}
    return [{deleted:0}];
  }};
  const first=cleanupOldHistory(db,new Date(),allow);
  await seen;
  assert.deepEqual(await cleanupOldHistory(db,new Date(),allow),{skipped:true,reason:'IN_PROGRESS'});
  resolveDb();await first;
});
test('DEBT-12: backend npm test script runs real tests and CI workflow exists',()=>{
  const scripts=JSON.parse(read('package.json')).scripts;
  assert.match(scripts.test,/test-all\.mjs/);
  assert.match(scripts['test:ci'],/test-all\.mjs --ci/);
  const workflow=fs.readFileSync(path.resolve(backend,'../.github/workflows/api-monitor-ci.yml'),'utf8');
  assert.match(workflow,/postgres:18/);
  assert.match(workflow,/npm run test:ci/);
  assert.match(workflow,/prisma migrate deploy/);
});
test('DEBT-06: lifetime monitor stats uses both rolled and retained counts',()=>{
  const src=read('src/services/monitor.service.js');
  assert.match(src,/monitor_check_daily_summaries/);
  assert.match(src,/archivedTotal/);
  assert.match(src,/latencyCount/);
});
