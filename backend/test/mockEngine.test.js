import test from 'node:test';
import assert from 'node:assert/strict';
import {MOCK_HOST,parseMockUrl,validatePathPattern,matchPath,chooseEndpoint,renderTemplate,matchesRules,normalizeRequest,mockUrl} from '../src/lib/mockEngine.js';
const uid='e87425ce-51fa-4aa0-8ce7-2bdb9a479042';
const url=`https://${MOCK_HOST}/${uid}/orders/123?page=2`;
const q=new URL(url).searchParams;
const e=(overrides={})=>({method:'GET',pathPattern:'/orders/:id',matchRules:[],requireState:null,...overrides});
test('strict virtual URL matching; does not impersonate real domain or localhost',()=>{
 assert.deepEqual(parseMockUrl(url),{serverId:uid,path:'/orders/123',query:q});
 for(const x of ['http://'+MOCK_HOST+'/'+uid+'/orders/1','https://localhost/'+uid+'/orders/1','https://mock.api-monitor.invalid.attacker.com/'+uid+'/orders/1','https://user:pass@'+MOCK_HOST+'/'+uid+'/orders/1','https://'+MOCK_HOST+'/not-uuid/orders','https://'+MOCK_HOST+'/'+uid+'/orders#fragment']) assert.equal(parseMockUrl(x),null);
 assert.equal(mockUrl(uid,'/orders/1'),`https://${MOCK_HOST}/${uid}/orders/1`);
});
test('path parameter matching and unsafe paths rejected',()=>{
 assert.deepEqual({...matchPath('/orders/:id','/orders/123')},{id:'123'});
 assert.equal(matchPath('/orders/:id','/orders/123/detail'),null);
 assert.equal(matchPath('/orders/:id','/orders/%2Fetc'),null);
 assert.equal(validatePathPattern('/users/:userId'),true);
 for(const x of ['/../secrets','//evil','orders','/orders?secret=x'])assert.equal(validatePathPattern(x),false);
});
test('priority and conditions select matching response deterministically',()=>{
 const list=[e({priority:10,matchRules:[{source:'QUERY',key:'page',operator:'EQ',value:'3'}]}),e({priority:2,matchRules:[{source:'QUERY',key:'page',operator:'EQ',value:'2'}]})];
 const found=chooseEndpoint(list,{method:'GET',path:'/orders/123',query:q,headers:{},body:null,scenarioState:'START'});
 assert.equal(found.endpoint.priority,2);assert.equal(found.params.id,'123');
 assert.equal(chooseEndpoint(list,{method:'POST',path:'/orders/123',query:q,headers:{},body:null,scenarioState:'START'}),null);
});
test('header rules support hyphenated names, body JSON paths and matching state',()=>{
 const headers={'X-Mode':'demo'};
 const request=normalizeRequest({method:'POST',headers,body:'{"data":{"item":"book"}}'});
 assert.equal(matchesRules([{source:'HEADER',key:'x-mode',operator:'EQ',value:'demo'},{source:'BODY',key:'data.item',operator:'CONTAINS',value:'boo'}],request,{},new URLSearchParams()),true);
 const found=chooseEndpoint([e({method:'POST',requireState:'PAID',matchRules:[]})],{...request,path:'/orders/1',query:q,scenarioState:'START'});
 assert.equal(found,null);
});
test('prototype keys cannot be used for rules or templates',()=>{
 assert.equal(matchesRules([{source:'BODY',key:'__proto__',operator:'EXISTS',value:''}],normalizeRequest({body:'{}'}),{},q),false);
 const result=renderTemplate({safe:'{{body.__proto__}}',value:'{{body.secret}}'},{body:{secret:'ok'},params:{},query:q,state:'START'},()=>uid);
 assert.equal(result.safe,null);assert.equal(result.value,'ok');
});
test('dynamic templates preserve types and deterministic shared uuid',()=>{
 const response=renderTemplate({id:'{{uuid}}',when:'{{now}}',num:'{{epochMs}}',reference:'{{params.id}}',page:'{{query.page}}',state:'{{state}}',fromBody:'{{body.amount}}'},
   {params:{id:'123'},query:q,body:{amount:49},state:'PAID'},()=>uid);
 assert.equal(response.id,uid);assert.equal(response.reference,'123');assert.equal(response.page,'2');assert.equal(response.fromBody,49);assert.equal(response.state,'PAID');assert.equal(typeof response.num,'number');
});
test('no embedded code evaluation',()=>{
 const response=renderTemplate({message:'{{constructor.constructor}}',script:'<script>alert(1)</script>'},{params:{},query:q,body:{},state:'START'},()=>uid);
 assert.equal(response.message,null);assert.equal(response.script,'<script>alert(1)</script>');
});
test('reject excessive output size',()=>{
 assert.throws(()=>renderTemplate({body:'x'.repeat(260000)},{params:{},query:q,body:{},state:'START'},()=>uid),{code:'RESPONSE_TOO_LARGE'});
});
