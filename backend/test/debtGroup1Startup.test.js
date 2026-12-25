// DEBT-04/05 runtime tests: real loopback port, fake workers and fake Prisma.
// No PostgreSQL, secrets, .env, or external network calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const stub = (name, starts, stops, delay = false) => `${starts ? `export async function ${starts}(){ console.log('WORKER_START ${name}'); ${delay ? "await new Promise(resolve => setTimeout(resolve, Number(process.env.FAKE_RECOVERY_MS || 0)));" : ''} }` : ''}\n${stops ? `export async function ${stops}(){ console.log('WORKER_STOP ${name}'); }` : ''}\n`;
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'api-monitor-debt-startup-'));
  const put = (name, contents) => {
    const dest = path.join(root, 'src', ...name.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, contents);
  };
  fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
  put('server.js', fs.readFileSync(path.join(backend, 'src/server.js')));
  put('app.js', "export default (req,res) => { res.writeHead(200, {'content-type':'text/plain'}); res.end('READY'); };\n");
  put('lib/prisma.js', `export const prisma={
    $queryRaw: async () => { if(process.env.FAKE_DB_FAIL === '1') throw Object.assign(new Error('database unavailable'),{code:'TEST_DB_DOWN'}); return [1]; },
    $disconnect: async () => {}
  };\n`);
  put('jobs/telegramWorker.js', stub('telegram','startTelegramWorker','stopTelegramWorker'));
  put('jobs/testingRunner.js', stub('testing','startTestingWorker','stopTestingWorker',true));
  put('jobs/monitorScheduler.js', stub('monitor','startMonitorScheduler','stopMonitorScheduler'));
  put('jobs/sessionCleanup.js', stub('cleanup','startSessionCleanup','stopSessionCleanup'));
  put('jobs/pushDelivery.js', stub('push','startPushDeliveryWorker','stopPushDeliveryWorker'));
  return root;
}
async function freePort(block = false) {
  const server=net.createServer();
  await new Promise((resolve,reject) => {server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const port=server.address().port;
  if (!block) await new Promise(resolve=>server.close(resolve));
  return {port, server:block?server:null};
}
function start(root, port, env={}) {
  const child=spawn(process.execPath, ['src/server.js'], {
    cwd:root, env:{...process.env,PORT:String(port),...env}, stdio:['ignore','pipe','pipe'],windowsHide:true,
  });
  let out='';
  child.stdout.on('data', data=>{out+=String(data);});
  child.stderr.on('data', data=>{out+=String(data);});
  const exited = new Promise(resolve => child.once('exit',(code,signal)=>resolve({code,signal})));
  return {child,exited,output:()=>out};
}
async function finish(proc) {
  if (proc.child.exitCode===null && proc.child.signalCode===null) proc.child.kill('SIGTERM');
  await Promise.race([proc.exited, pause(4000)]);
  if (proc.child.exitCode===null && proc.child.signalCode===null) proc.child.kill('SIGKILL');
}
async function get(port) {
  return new Promise(resolve => {
    const r=http.get({host:'127.0.0.1',port,path:'/api/v1/health',timeout:350},res=>{
      res.resume();res.once('end',()=>resolve(res.statusCode));
    });
    r.once('error',()=>resolve(null));
    r.once('timeout',()=>{r.destroy();resolve(null);});
  });
}

test('DEBT-05: DB down exits before binding port or starting a worker',async()=>{
  const root=fixture();const {port}=await freePort();const p=start(root,port,{FAKE_DB_FAIL:'1'});
  try {
    const result=await Promise.race([p.exited,pause(4500).then(()=>({code:'TIMEOUT'}))]);
    assert.equal(result.code,1,p.output());
    assert.match(p.output(),/STARTUP FAILED/);
    assert.doesNotMatch(p.output(),/WORKER_START/);
    assert.equal(await get(port),null);
  } finally { await finish(p);fs.rmSync(root,{recursive:true,force:true}); }
});

test('DEBT-04: second process with occupied port never starts workers',async()=>{
  const root=fixture();const {port,server}=await freePort(true);const p=start(root,port);
  try {
    const result=await Promise.race([p.exited,pause(4500).then(()=>({code:'TIMEOUT'}))]);
    assert.equal(result.code,1,p.output());
    assert.match(p.output(),/STARTUP FAILED/);
    assert.doesNotMatch(p.output(),/WORKER_START/);
  } finally { await finish(p);await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true}); }
});

test('DEBT-05: binding succeeded but recovery pending yields 503 until ready',async()=>{
  const root=fixture();const {port}=await freePort();const p=start(root,port,{FAKE_RECOVERY_MS:'1000'});
  let got503=false,got200=false;
  try {
    for(let i=0;i<75;i++){
      const status=await get(port);
      if(status===503)got503=true;
      if(status===200){got200=true;break;}
      await pause(40);
    }
    assert.equal(got503,true,'API should not be usable before runner recovery');
    assert.equal(got200,true,'API becomes available once workers have started');
    assert.match(p.output(),/WORKER_START monitor/);
  } finally {await finish(p);fs.rmSync(root,{recursive:true,force:true});}
});
