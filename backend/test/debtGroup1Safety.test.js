import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root,rel),'utf8');
class HttpError extends Error {
  constructor(status,code,message) { super(message); this.status=status; this.code=code; }
}
let importSequence=0;
// Import production service source with import bindings replaced by controlled stubs.
// No database connection, .env read, test data persistence or network call.
async function isolatedService(rel, bindings) {
  let source=read(rel);
  source=source.replace(/^import\s+[^\n]*\n/gm,'');
  assert.doesNotMatch(source, /^import /m, 'all external imports should be mocked');
  globalThis.__debtGroup1Mocks={
    prisma: bindings.prisma, withSerializableTransaction: bindings.serial,
    HttpError, MAX_MONITORS_PER_USER:2, nextDueTime:()=>new Date(),
    normalizeAssertion:x=>x, requireOwnedRequest:async (...args)=> {
      assert.equal(args.at(-1),bindings.tx,'ownership guard must be inside transaction');
    },
    normalizeOpenApi:()=>{},readOpenApiDocument:()=>({openapi:'3.1.0'}),
    randomUUID:()=> '10000000-0000-4000-8000-000000000000',
    encryptVariable:x=>'encrypted:'+x,encryptionReady:()=>true,
    Prisma:{DbNull:'db-null'},
    webPushModule:{default:{setVapidDetails(){},sendNotification:async()=>{}}},
    // New DEBT Group 2 dependencies are intentionally inert in this isolated test.
    projectOwnerScope:ownerId=>({workspace:{is:{ownerId}}}),
    requestOwnerScope:ownerId=>({project:{is:{workspace:{is:{ownerId}}}}}),
    geminiFetch:async()=>assert.fail('no network in this test'),
    isPermanentPushError:()=>false,pushPayload:()=>({}),retryDelayMs:()=>1000,
  };
  const variables=`const { prisma, withSerializableTransaction, HttpError, MAX_MONITORS_PER_USER, nextDueTime,
    normalizeAssertion, requireOwnedRequest, normalizeOpenApi, readOpenApiDocument,
    randomUUID, encryptVariable, encryptionReady, Prisma, webPushModule,
    projectOwnerScope, requestOwnerScope, geminiFetch,
    isPermanentPushError, pushPayload, retryDelayMs } = globalThis.__debtGroup1Mocks;\n`;
  const url='data:text/javascript;base64,'+Buffer.from(variables+source).toString('base64')+'#'+(++importSequence);
  return import(url);
}
function serialDb() {
  let inTx=false;
  let previous=Promise.resolve();
  const serial=async callback=>{
    const current=previous.then(async()=>{inTx=true;try{return await callback(tx);}finally{inTx=false;}});
    previous=current.catch(()=>{});
    return current;
  };
  const needsTx=()=>assert.equal(inTx,true,'quota count/create must occur inside Serializable callback');
  const tx={};
  return {serial,tx,needsTx};
}

test('DEBT-04: importing Express app no longer starts background workers',()=>{
  const source=read('src/app.js');
  assert.doesNotMatch(source,/\bstartTestingWorker\s*\(/);
  assert.doesNotMatch(source,/\bstartSessionCleanup\s*\(/);
  assert.doesNotMatch(source,/\bstartPushDeliveryWorker\s*\(/);
});
test('DEBT-05/04: DB preflight precedes socket bind; port bind precedes recovery and worker start',()=>{
  const source=read('src/server.js');
  const db=source.indexOf('await prisma.$queryRaw');
  const testing=source.indexOf('await startTestingWorker()');
  const listen=source.indexOf('await listenHttp()');
  assert.ok(db>=0 && listen>db && testing>listen);
  assert.match(source,/if \(!ready\)/);
  assert.match(source,/SERVICE_STARTING/);
  assert.match(source,/\[STARTUP FAILED\]/);
  assert.match(source,/process\.exit\(1\)/);
});
test('DEBT-04: push worker stop blocks new drains',async()=>{
  let queries=0;
  const prisma={pushDelivery:{updateMany:async()=>{queries++;return {count:0};}}};
  const worker=await isolatedService('src/jobs/pushDelivery.js',{prisma,tx:{},serial:async cb=>cb({})});
  await worker.stopPushDeliveryWorker();
  await worker.drainPushDeliveries();
  assert.equal(queries,0);
});
test('DEBT-07: expired OAuth attempts removed along with sessions',async()=>{
  let oauthWhere=null;let sessionWhere=null;
  const prisma={
    authSession:{deleteMany:async arg=>{sessionWhere=arg.where;return {count:1};}},
    socialOauthAttempt:{deleteMany:async arg=>{oauthWhere=arg.where;return {count:2};}},
  };
  let source=read('src/jobs/sessionCleanup.js').replace(/^import[^\n]*\n/gm,'');
  const prefix='const prisma = globalThis.__debtCleanupPrisma;\n';
  globalThis.__debtCleanupPrisma=prisma;
  const {cleanupAuthSessions}=await import('data:text/javascript;base64,'+Buffer.from(prefix+source).toString('base64'));
  const log=console.log;
  console.log=()=>{};
  try{await cleanupAuthSessions();}finally{console.log=log;}
  assert.ok(sessionWhere?.OR?.length===3);
  assert.ok(oauthWhere?.expiresAt?.lt instanceof Date);
});
test('DEBT-08: concurrent monitor creations stop at quota even with race',async()=>{
  const {serial,tx,needsTx}=serialDb();const items=[];
  tx.monitor={count:async()=>{needsTx();return items.length;},create:async ({data})=>{needsTx();items.push(data);return data;}};
  const prisma={apiRequest:{findFirst:async()=>({id:'r'})}};
  const m=await isolatedService('src/services/monitor.service.js',{prisma,tx,serial});
  const attempts=await Promise.allSettled(Array.from({length:10},()=>m.createMonitor('u',{requestId:'r',intervalSeconds:60,timeoutMs:1000,isEnabled:true})));
  assert.equal(items.length,2);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,2);
  assert.ok(attempts.filter(x=>x.status==='rejected').every(x=>x.reason.code==='MONITOR_LIMIT_REACHED'));
});
test('DEBT-08: mock server quota checked in transaction',async()=>{
  const {serial,tx,needsTx}=serialDb();let count=0;
  tx.mockServer={count:async()=>{needsTx();return count;},create:async({data})=>{needsTx();count++;return data;}};
  const m=await isolatedService('src/services/mockServers.service.js',{prisma:{},tx,serial});
  await m.createServer('u',{name:'test'});
  assert.equal(count,1);
});
test('DEBT-08: mock endpoint quota checked in transaction',async()=>{
  const {serial,tx,needsTx}=serialDb();let count=0;
  tx.mockEndpoint={count:async()=>{needsTx();return count;},create:async({data})=>{needsTx();count++;return data;}};
  const prisma={mockServer:{findFirst:async()=>({id:'s'})}};
  const m=await isolatedService('src/services/mockServers.service.js',{prisma,tx,serial});
  await m.saveEndpoint('u','s',{name:'test'});
  assert.equal(count,1);
});
test('DEBT-08: environment create quota checked in transaction',async()=>{
  const {serial,tx,needsTx}=serialDb();let count=0;
  tx.apiEnvironment={count:async()=>{needsTx();return count;},create:async({data})=>{needsTx();count++;return data;}};
  const m=await isolatedService('src/services/environment.service.js',{prisma:{},tx,serial});
  await m.createEnvironment('u',{name:'test'});
  assert.equal(count,1);
});
test('DEBT-08: environment variable upsert quota checked in transaction',async()=>{
  const {serial,tx,needsTx}=serialDb();let count=0;
  tx.apiEnvironment={findFirst:async()=>{needsTx();return {id:'e'};}};
  tx.apiEnvironmentVariable={findUnique:async()=>{needsTx();return null;},count:async()=>{needsTx();return count;},upsert:async()=>{needsTx();count++;}};
  const m=await isolatedService('src/services/environment.service.js',{prisma:{},tx,serial});
  await m.upsertVariable('u','e',{name:'token',value:'secret',isSecret:true});
  assert.equal(count,1);
});
test('DEBT-08: contract quota checked in transaction',async()=>{
  const {serial,tx,needsTx}=serialDb();let count=0;
  tx.apiContract={count:async()=>{needsTx();return count;},create:async({data})=>{needsTx();count++;return data;}};
  const prisma={project:{findFirst:async()=>({id:'p'})}};
  const m=await isolatedService('src/services/contract.service.js',{prisma,tx,serial});
  await m.createContract('u',{projectId:'p',source:'{}',format:'json',name:'test',version:'1'});
  assert.equal(count,1);
});
test('DEBT-08: assertion quota and ownership checked inside transaction',async()=>{
  const {serial,tx,needsTx}=serialDb();let count=0;
  tx.requestAssertion={count:async()=>{needsTx();return count;},create:async({data})=>{needsTx();count++;return data;}};
  const m=await isolatedService('src/services/assertionManagement.service.js',{prisma:{},tx,serial});
  await m.addAssertion('u','w','p','r',{type:'STATUS',operator:'EQ',expectedValue:200});
  assert.equal(count,1);
});

test('BUG-07 compatibility: environment rename preserves unique-name conflict mapping',()=>{
  const source=read('src/services/environment.service.js');
  const update=source.slice(source.indexOf('export async function updateEnvironment'),source.indexOf('export async function deleteEnvironment'));
  assert.match(update,/catch \(error\)/);
  assert.match(update,/error\?\.code === 'P2002'/);
  assert.match(update,/ENVIRONMENT_EXISTS/);
});

test('DEBT-08: 120 concurrent contract creates cannot exceed quota 100 (serial DB simulation)',async()=>{
  const {serial,tx,needsTx}=serialDb();let count=0;
  tx.apiContract={count:async()=>{needsTx();return count;},create:async({data})=>{needsTx();count++;return data;}};
  const prisma={project:{findFirst:async()=>({id:'p'})}};
  const m=await isolatedService('src/services/contract.service.js',{prisma,tx,serial});
  const results=await Promise.allSettled(Array.from({length:120},(_,i)=>m.createContract('u',{projectId:'p',source:'{}',format:'json',name:'C'+i,version:'1'})));
  assert.equal(count,100);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,100);
  assert.equal(results.filter(x=>x.status==='rejected').length,20);
  assert.ok(results.filter(x=>x.status==='rejected').every(x=>x.reason.code==='CONTRACT_LIMIT'));
});

test('DEBT-08: 70 concurrent unique environment variables stay within quota 50 (simulation)',async()=>{
  const {serial,tx,needsTx}=serialDb();const names=new Set();
  tx.apiEnvironment={findFirst:async()=>{needsTx();return {id:'env'};}};
  tx.apiEnvironmentVariable={
    findUnique:async({where})=>{needsTx();return names.has(where.environmentId_name.name)?{id:'existing'}:null;},
    count:async()=>{needsTx();return names.size;},
    upsert:async({where})=>{needsTx();names.add(where.environmentId_name.name);},
  };
  const m=await isolatedService('src/services/environment.service.js',{prisma:{},tx,serial});
  const results=await Promise.allSettled(Array.from({length:70},(_,i)=>m.upsertVariable('u','env',{name:'K'+i,value:'safe',isSecret:true})));
  assert.equal(names.size,50);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,50);
  assert.ok(results.filter(x=>x.status==='rejected').every(x=>x.reason.code==='VARIABLE_LIMIT'));
});
