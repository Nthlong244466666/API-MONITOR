// Regression tests for BUG-01/02, using actual scheduling/slot/runner code and injected test doubles.
// No database connection or outbound HTTP request is performed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const read = rel => readFileSync(fileURLToPath(new URL('../src/' + rel, import.meta.url)), 'utf8');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const error = code => Object.assign(new Error(code), {code});
const until = async (fn, ms=800) => {
  const end = Date.now() + ms;
  while(Date.now() < end) { const value = await fn(); if(value) return value; await sleep(5); }
  throw new Error('Timed out waiting for fixture');
};
function loadSlots() {
  const code = read('middleware/executionLimit.middleware.js')
    .replace(/^import .*?;\s*$/gm, '')
    .replace(/export (const|async function)/g, '$1');
  const rateLimit=()=>({});
  class HttpError extends Error {constructor(status, code, message){super(message);this.status=status;this.code=code;}}
  return new Function('rateLimit','HttpError',`${code}\nreturn {withExecutionSlot};`)(rateLimit,HttpError);
}
function gate() {
  let open;
  const wait=new Promise(resolve => {open=resolve;});
  return {wait,open:()=>open()};
}

test('BUG-01: four background executions from one user all run, max 2 active', async()=>{
  const {withExecutionSlot}=loadSlots();
  let active=0,peak=0,count=0;
  const tasks=Array.from({length:4},()=>withExecutionSlot('owner',async()=>{
    active++; peak=Math.max(peak,active);await sleep(25);active--;count++;
  },{mode:'wait',waitTimeoutMs:400}));
  await Promise.all(tasks);
  assert.equal(count,4);assert.equal(peak,2);
});

test('BUG-02: manual execution remains 429; background waits and executes once slot frees',async()=>{
  const {withExecutionSlot}=loadSlots();const g=gate();let calls=0;
  const busy=Array.from({length:2},()=>withExecutionSlot('owner',()=>g.wait));
  await assert.rejects(()=>withExecutionSlot('owner',()=>{calls++;}),e=>e.status===429&&e.code==='EXECUTION_BUSY');
  const background=withExecutionSlot('owner',async()=>{calls++;return 'PASSED';},{mode:'wait',waitTimeoutMs:400});
  await sleep(20);assert.equal(calls,0);
  g.open();
  assert.equal(await background,'PASSED');assert.equal(calls,1);
  await Promise.all(busy);
});

test('bounded wait times out without executing; slot counts stay healthy', async()=>{
  const {withExecutionSlot}=loadSlots();const g=gate();let calls=0;
  const busy=Array.from({length:2},()=>withExecutionSlot('owner',()=>g.wait));
  await assert.rejects(()=>withExecutionSlot('owner',()=>{calls++},{mode:'wait',waitTimeoutMs:25}),e=>e.code==='EXECUTION_QUEUE_TIMEOUT');
  assert.equal(calls,0);
  g.open();await Promise.all(busy);
  assert.equal(await withExecutionSlot('owner',async()=>++calls),1);
});

test('waiting can be canceled before sending a request; no slot leak',async()=>{
  const {withExecutionSlot}=loadSlots();const g=gate();let cancel=false,calls=0;
  const busy=Array.from({length:2},()=>withExecutionSlot('owner',()=>g.wait));
  const waiting=withExecutionSlot('owner',()=>{calls++},{mode:'wait',waitTimeoutMs:1000,shouldCancel:async()=>cancel});
  await sleep(10);cancel=true;
  await assert.rejects(()=>waiting,e=>e.code==='WORKFLOW_CANCELLED');
  g.open();await Promise.all(busy);assert.equal(calls,0);
  await withExecutionSlot('owner',async()=>{calls++});assert.equal(calls,1);
});

test('queued busy user cannot block eligible different user',async()=>{
  const {withExecutionSlot}=loadSlots();const g=gate();let ran=false;
  const busy=Array.from({length:2},()=>withExecutionSlot('A',()=>g.wait));
  const waiting=withExecutionSlot('A',async()=>{}, {mode:'wait',waitTimeoutMs:400});
  await sleep(5);
  await withExecutionSlot('B',async()=>{ran=true},{mode:'wait',waitTimeoutMs:100});
  assert.equal(ran,true);
  g.open();await Promise.all([...busy,waiting]);
});

test('global hard ceiling stays at 10 across distinct users',async()=>{
  const {withExecutionSlot}=loadSlots();const g=gate();let active=0,peak=0;
  const running=Array.from({length:10},(_,i)=>withExecutionSlot(`user-${i}`,async()=>{
    active++;peak=Math.max(peak,active);await g.wait;active--;
  }));
  const waiting=withExecutionSlot('eleventh',async()=>{active++;peak=Math.max(peak,active);active--;},{mode:'wait',waitTimeoutMs:500});
  await sleep(10);assert.equal(peak,10);
  g.open();await Promise.all([...running,waiting]);assert.equal(peak,10);
});

function loadScheduler(prisma,runClaimedMonitor) {
  const code=read('jobs/monitorScheduler.js')
    .replace(/^import .*?;\s*$/gm,'')
    .replace(/export (async function|function)/g,'$1');
  const nextDueTime=(now,interval)=>new Date(now.getTime()+interval*1000);
  return new Function('prisma','runClaimedMonitor','nextDueTime',`${code}\nreturn {schedulerTick,stopMonitorScheduler};`)(prisma,runClaimedMonitor,nextDueTime);
}
function scheduledFixture(n=4) {
  const now=new Date('2026-12-24T00:00:00.000Z');
  const monitors=Array.from({length:n},(_,i)=>({id:`monitor-${i}`,nextCheckAt:new Date(now.getTime()-1000),isEnabled:true,intervalSeconds:600}));
  const prisma={monitor:{
    findMany:async()=>monitors.filter(m=>m.isEnabled && m.nextCheckAt<=now).map(m=>({...m})),
    updateMany:async({where,data})=>{
      const found=monitors.find(m=>m.id===where.id&&m.isEnabled===where.isEnabled&&m.nextCheckAt.getTime()===where.nextCheckAt.getTime());
      if(!found)return {count:0};found.nextCheckAt=data.nextCheckAt;return{count:1};
    },
  }};
  return {now,monitors,prisma};
}
test('BUG-01 scheduler claims four monitors and all four run through queued slots',async()=>{
  const {withExecutionSlot}=loadSlots();const {now,prisma}=scheduledFixture();
  const checks=[];
  const runClaimedMonitor=(id)=>withExecutionSlot('owner',async()=>{await sleep(20);checks.push(id)},{mode:'wait',waitTimeoutMs:500});
  const errors=[];const scheduler=loadScheduler(prisma,runClaimedMonitor);
  await scheduler.schedulerTick({now,onError:(...e)=>errors.push(e)});
  await until(()=>checks.length===4);
  await scheduler.stopMonitorScheduler();
  assert.equal(new Set(checks).size,4);assert.deepEqual(errors,[]);
});

test('BUG-01: when queue times out, scheduler restores claimed nextCheckAt',async()=>{
  const {now,monitors,prisma}=scheduledFixture(1);
  const before=monitors[0].nextCheckAt.getTime();
  const scheduler=loadScheduler(prisma,async()=>{throw error('EXECUTION_QUEUE_TIMEOUT')});
  await scheduler.schedulerTick({now});
  await until(()=>monitors[0].nextCheckAt.getTime()===before);
  await scheduler.stopMonitorScheduler();
  assert.equal(monitors[0].nextCheckAt.getTime(),before);
});

test('BUG-01: shutdown while waiting restores due time without marking DOWN',async()=>{
  const {now,monitors,prisma}=scheduledFixture(1);
  const before=monitors[0].nextCheckAt.getTime();
  const scheduler=loadScheduler(prisma,async(_id,{shouldCancel})=>{
    await sleep(20);
    if(shouldCancel())throw error('WORKFLOW_CANCELLED');
  });
  await scheduler.schedulerTick({now});
  await scheduler.stopMonitorScheduler();
  assert.equal(monitors[0].nextCheckAt.getTime(),before);
});

test('BUG-02 cancellation thrown from execution must bubble through workflow engine',async()=>{
  // The workflow engine is pure and has no database dependency.
  const {executeWorkflowStep}=await import('../src/services/workflowEngine.js');
  await assert.rejects(()=>executeWorkflowStep({method:'POST',policy:null,values:{},
    isCancelled:async()=>false,execute:async()=>{throw error('WORKFLOW_CANCELLED')}}),
    e=>e.code==='WORKFLOW_CANCELLED');
});

function bootTestRun({ executeSavedRequest, requestChanged = false } = {}) {
  const when=new Date('2026-12-24T09:00:00.000Z');
  const step={id:'step-1',requestId:'req-1',requestUpdatedAt:when,method:'GET',status:'PENDING',workflowPolicy:null,
    position:0,extractRules:[],urlTemplate:null};
  const run={id:'run-1',status:'PENDING',userId:'owner',stopOnFailure:true,
    environmentId:null,iterationDataCiphertext:null,steps:[step],cancelRequested:false};
  const log=[];
  const prisma={
    testRun:{
      updateMany:async({where,data})=>{
        if(run.status!==where.status)return{count:0};Object.assign(run,data);return{count:1};
      },
      findUnique:async({include,select})=>{
        if(include)return {...run,steps:[{...step}]};
        if(select?.status)return {status:run.status,cancelRequested:run.cancelRequested};
        return {cancelRequested:run.cancelRequested};
      },
    },
    testRunStep:{
      updateMany:async({where,data})=>{
        if(step.status!==where.status)return{count:0};Object.assign(step,data);return{count:1};
      },
      update:async({data})=>{Object.assign(step,data);log.push({...data});return{...step}},
      findMany:async()=>[{status:step.status}],
    },
    apiRequest:{findFirst:async()=>({id:'req-1',projectId:'project-1',method:requestChanged?'POST':'GET',
      updatedAt:when,project:{workspaceId:'workspace-1',workspace:{ownerId:'owner'}}})},
  };
  const executeWorkflowStep=async({execute})=>{
    const result=await execute();
    return {kind:'COMPLETE',passed:result.isSuccess,result,errorCode:null,attempts:[{attempt:1,status:'PASSED'}]};
  };
  const source=read('jobs/testingRunner.js')
    .replace(/^import .*?;\s*$/gm,'')
    .replace(/export (async function|function)/g,'$1');
  const impl={prisma,decryptVariable:()=>'',executeSavedRequest,safeAssertionResults:()=>[],
    normalizeWorkflowPolicy:()=>({}),shouldStopOnStepFailure:()=>true,executeWorkflowStep,
    publicWorkflowError:code=>code??'EXECUTION_FAILED'};
  const processRun=new Function(...Object.keys(impl),`${source}\nreturn processRun;`)(...Object.values(impl));
  return {processRun:()=>processRun(run.id),run,step,log};
}

test('BUG-02: actual Testing Runner waits for two busy manual slots and marks run PASSED',async()=>{
  const {withExecutionSlot}=loadSlots();const g=gate();let requestsSent=0;
  const manual=Array.from({length:2},()=>withExecutionSlot('owner',()=>g.wait));
  const f=bootTestRun({executeSavedRequest:async(user,ws,project,id,workflow)=>{
    assert.equal(workflow.expectedUpdatedAt,Date.parse('2026-12-24T09:00:00.000Z'));
    assert.equal(workflow.expectedMethod,'GET');
    return withExecutionSlot(user,async()=>{requestsSent++;return{isSuccess:true,statusCode:200,assertionResults:[]}},
      {mode:'wait',waitTimeoutMs:400,shouldCancel:workflow.backgroundSlot.shouldCancel});
  }});
  const task=f.processRun();
  await sleep(30);assert.equal(requestsSent,0);
  g.open();await Promise.all(manual);await task;
  assert.equal(requestsSent,1);assert.equal(f.run.status,'PASSED');
  assert.equal(f.step.status,'PASSED');assert.equal(f.step.errorCode,null);
});

test('BUG-02: capacity timeout is retried before request was sent, not a workflow FAIL',async()=>{
  let acquisitionTries=0,executed=0;
  const f=bootTestRun({executeSavedRequest:async()=>{
    if(++acquisitionTries===1)throw error('EXECUTION_QUEUE_TIMEOUT');
    executed++;return {isSuccess:true,statusCode:200,assertionResults:[]};
  }});
  await f.processRun();
  assert.equal(acquisitionTries,2);assert.equal(executed,1);
  assert.equal(f.run.status,'PASSED');assert.equal(f.step.status,'PASSED');
});

test('BUG-02: changed request revision is rejected before sending a workflow step',async()=>{
  let executed=0;
  const f=bootTestRun({requestChanged:true,executeSavedRequest:async()=>{executed++;return{isSuccess:true};}});
  await f.processRun();
  assert.equal(executed,0);
  assert.equal(f.run.status,'FAILED');assert.equal(f.step.errorCode,'REQUEST_CHANGED');
});

function bootQueuedMonitor({withExecutionSlot}) {
  let reads=0,network=0,checks=0;
  const monitor={id:'m1',isEnabled:true,timeoutMs:1000,request:{id:'r1',method:'GET',url:'https://example.com/',headers:{},body:null,
    project:{workspace:{ownerId:'owner'}},assertions:[]}};
  const prisma={monitor:{findUnique:async({select})=>{reads++;return select?.timeoutMs?monitor:null;}},
    $transaction:async()=>{checks++;throw Error('Unexpected check')} };
  const impl={prisma,queueTelegramForNotification:async()=>{},decryptRequestForExecution:x=>x,
    safeHttpRequest:async()=>{network++;return {statusCode:200,responseTimeMs:1,responseHeaders:{},responseBody:'{}'}},
    parseMockUrl:()=>null,dispatchMockRequest:async()=>{throw Error('mock')},
    evaluateAssertions:()=>({isSuccess:true}),validateTargetUrl:()=>{},UnsafeTargetError:class UnsafeTargetError extends Error{},
    withExecutionSlot,safeFailureCode:()=> 'NETWORK_ERROR',stateAfterCheck:()=>({}),
    incidentEvent:()=>null,incidentReason:()=>null,notificationMessage:()=>null};
  const compiled=read('services/monitorRunner.service.js')
    .replace(/^import .*?;\s*$/gm,'')
    .replace('export async function runClaimedMonitor(','async function runClaimedMonitor(');
  const run=new Function(...Object.keys(impl),`${compiled}\nreturn runClaimedMonitor;`)(...Object.values(impl));
  return {monitor,run:()=>run('m1'),state:()=>({reads,network,checks})};
}

test('BUG-01: disabling Monitor during slot wait prevents stale network execution',async()=>{
  const {withExecutionSlot}=loadSlots();const g=gate();
  const manual=Array.from({length:2},()=>withExecutionSlot('owner',()=>g.wait));
  const f=bootQueuedMonitor({withExecutionSlot});
  const result=f.run();
  await until(()=>f.state().reads===1);
  f.monitor.isEnabled=false;
  g.open();await Promise.all(manual);
  assert.equal(await result,null);
  assert.ok(f.state().reads>=2);
  assert.equal(f.state().network,0);
  assert.equal(f.state().checks,0);
});

test('BUG-01: changed owner during slot wait cannot send request under former owner',async()=>{
  const {withExecutionSlot}=loadSlots();const g=gate();
  const manual=Array.from({length:2},()=>withExecutionSlot('owner',()=>g.wait));
  const f=bootQueuedMonitor({withExecutionSlot});
  const result=f.run();
  await until(()=>f.state().reads===1);
  f.monitor.request.project.workspace.ownerId='other';
  g.open();await Promise.all(manual);
  assert.equal(await result,null);
  assert.ok(f.state().reads>=2);
  assert.equal(f.state().network,0);
});
