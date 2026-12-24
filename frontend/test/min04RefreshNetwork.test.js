import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({resolve(specifier,context,next){try{return next(specifier,context);}catch(error){if(specifier.startsWith('.'))return next(`${specifier}.js`,context);throw error;}}});
const { createApiClient }=await import('../src/services/apiClient.js');
const { ApiError }=await import('../src/services/authService.js');
async function probe({refreshError,refreshToken='new',retryError=false,secondStatus=200}) {
  const before=globalThis.fetch; let calls=0,logouts=0;
  globalThis.fetch=async()=>{calls++;if(calls===1)return new Response('{}',{status:401});if(retryError)throw Error('offline');return new Response(secondStatus===200?'{"success":true,"data":{"ok":true}}':'{}',{status:secondStatus});};
  try{
    const api=createApiClient({getAccessToken:()=> 'old',refreshAccessToken:async()=>{if(refreshError)throw refreshError;return refreshToken;},onUnauthorized:()=>logouts++});
    try {const data=await api('/workspaces');return {data,logouts,calls};} catch(error){return {error,logouts,calls};}
  }finally {globalThis.fetch=before;}
}
test('MIN-04: network failure refreshing token does not sign user out',async()=>{
  const r=await probe({refreshError:new ApiError('NETWORK_ERROR','offline')});
  assert.equal(r.logouts,0);assert.equal(r.error.code,'NETWORK_ERROR');
});
test('MIN-04: backend 503 during refresh does not sign user out',async()=>{
  const r=await probe({refreshError:new ApiError('SERVICE_UNAVAILABLE','fail',undefined,503)});
  assert.equal(r.logouts,0);assert.equal(r.error.status,503);
});
test('MIN-04: network dies during retried request, keep session',async()=>{
  const r=await probe({retryError:true});assert.equal(r.logouts,0);assert.equal(r.error.code,'NETWORK_ERROR');
});
test('MIN-04: refresh HTTP 401 signs user out exactly once',async()=>{
  const r=await probe({refreshError:new ApiError('INVALID_REFRESH_TOKEN','expired',undefined,401)});
  assert.equal(r.logouts,1);assert.equal(r.error.code,'SESSION_EXPIRED');
});
test('MIN-04: refresh returns no token, signs out',async()=>{
  const r=await probe({refreshToken:''});assert.equal(r.logouts,1);assert.equal(r.error.status,401);
});
test('MIN-04: refreshed request HTTP 401 signs out',async()=>{
  const r=await probe({secondStatus:401});assert.equal(r.logouts,1);assert.equal(r.error.status,401);
});
test('MIN-04: success after refresh keeps auth',async()=>{
  const r=await probe({});assert.deepEqual(r.data,{ok:true});assert.equal(r.logouts,0);
});
