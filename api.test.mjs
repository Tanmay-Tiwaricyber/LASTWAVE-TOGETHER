import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeHandler} from './api/together.mjs';

function fakeBackend() {
  const map = new Map();
  return {
    auth: {verifyIdToken: async token => {
      if (!['owner', 'guest', 'stranger'].includes(token)) throw new Error('invalid');
      return {uid: token};
    }},
    db: {ref: path => ({
      set: async value => {map.set(path,structuredClone(value));},
      get: async () => ({val: () => structuredClone(map.get(path) ?? null)}),
      transaction: async update => {
        // Call synchronously before resolving, modeling serialized per-path commits.
        const old = structuredClone(map.get(path) ?? null);
        const next = update(old);
        if (next === undefined) return {committed: false};
        map.set(path,structuredClone(next));
        return {committed:true};
      },
    })},
  };
}
function response() {
  return {headers:{}, setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(x){this.data=x;return this;}};
}
async function request(handler, user, body, method='POST') {
  const res = response(); await handler({method,headers:{authorization:user ? `Bearer ${user}` : ''},body},res); return res;
}

test('requires authentication and POST', async () => {
  const h=makeHandler(()=>fakeBackend());
  assert.equal((await request(h,null,{})).code,401);
  assert.equal((await request(h,'nobody',{})).code,401);
  assert.equal((await request(h,'owner',{},'GET')).code,405);
});
test('create, atomic join, consent, mix and revoke remain participant scoped', async () => {
  const db=fakeBackend(), h=makeHandler(()=>db);
  const c=await request(h,'owner',{action:'create'});
  assert.equal(c.code,201);
  const {roomId,inviteCode}=c.data;
  assert.equal((await request(h,'stranger',{action:'mix',roomId})).code,403);
  assert.equal((await request(h,'owner',{action:'join',roomId,inviteCode})).code,403);
  assert.equal((await request(h,'stranger',{action:'join',roomId,inviteCode:'A'.repeat(43)})).code,403);
  const [first,second]=await Promise.all(['guest','stranger'].map(u=>request(h,u,{action:'join',roomId,inviteCode})));
  assert.deepEqual([first.code,second.code],[200,403]);
  assert.equal((await request(h,'owner',{action:'contribute',roomId,tracks:[]})).code,400);
  const track={id:'v',source:'youtube',title:'Song',artist:'Artist'};
  assert.equal((await request(h,'owner',{action:'contribute',roomId,consent:true,tracks:[track]})).code,200);
  assert.equal((await request(h,'guest',{action:'mix',roomId})).data.ready,false);
  assert.equal((await request(h,'guest',{action:'contribute',roomId,consent:true,tracks:[track]})).code,200);
  const mix=await request(h,'guest',{action:'mix',roomId});
  assert.equal(mix.data.ready,true); assert.equal(mix.data.commonTrackCount,1);
  assert.equal((await request(h,'stranger',{action:'leave',roomId})).code,403);
  assert.equal((await request(h,'guest',{action:'leave',roomId})).code,200);
  assert.equal((await request(h,'owner',{action:'mix',roomId})).code,403);
});
test('rejects oversized and malformed submissions',async () => {
  const h=makeHandler(()=>fakeBackend());
  assert.equal((await request(h,'owner',{action:'mix',roomId:'invalid'})).code,400);
  const {data:{roomId}}=await request(h,'owner',{action:'create'});
  assert.equal((await request(h,'owner',{action:'contribute',roomId,consent:true,tracks:new Array(201).fill({})})).code,400);
});
test('per-account request quota rejects excess traffic',async () => {
  const h=makeHandler(()=>fakeBackend());
  // Share a single fake backend across requests, as the real database does.
  const db=fakeBackend(), handler=makeHandler(()=>db);
  for(let i=0;i<60;i++) assert.equal((await request(handler,'owner',{action:'mix',roomId:'invalid'})).code,400);
  assert.equal((await request(handler,'owner',{action:'mix',roomId:'invalid'})).code,429);
  assert.equal((await request(handler,'guest',{action:'mix',roomId:'invalid'})).code,400);
});
