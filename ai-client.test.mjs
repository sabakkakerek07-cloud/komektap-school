import test from 'node:test';
import assert from 'node:assert/strict';
import { createAIClient } from './ai-client.mjs';

function setup(fetcher, extra = {}) {
  const values = new Map(), calls = [];
  let clock = 0;
  const storage = { getItem: key => values.get(key), setItem: (key,value) => values.set(key,value),
    removeItem: key => values.delete(key) };
  const session = { user: { id: 'teacher' }, access_token: 'token' };
  const client = createAIClient({ url: 'https://project.example', key: 'public', getSession: async () => session,
    refreshSession: async () => ({ ...session, access_token: 'refreshed' }), storage,
    now: () => clock, sleep: async ms => { clock += ms; }, budgetMs: 10000,
    fetcher: async (url,init) => { calls.push({url,...init,body:JSON.parse(init.body)}); return fetcher(calls.length, calls.at(-1)); }, ...extra });
  return { client, calls, values };
}
test('lost connection retries the same identity and waits for saved generation', async () => {
  const { client, calls, values } = setup((n,request) => {
    if(n===1)throw new TypeError('network');
    if(n===2)return Response.json({ pending:true,requestId:request.body.requestId,retryAfter:1 },{status:202});
    return Response.json({questions:[]});
  });
  await client('generate-homework',{topic:'Зат есім'},{deduplicate:true});
  assert.equal(calls.length,3);
  assert.equal(new Set(calls.map(c=>c.body.requestId)).size,1);
  assert.equal(values.size,0);
});
test('simultaneous identical clicks share one request', async () => {
  let finish;
  const {client,calls}=setup(()=>new Promise(resolve=>finish=resolve));
  const first=client('generate-homework',{topic:'Етістік'},{deduplicate:true});
  const second=client('generate-homework',{topic:'Етістік'},{deduplicate:true});
  while(!finish)await new Promise(resolve=>setImmediate(resolve));
  finish(Response.json({questions:[]}));
  assert.deepEqual(await first,await second);
  assert.equal(calls.length,1);
});
test('expired session is refreshed once and keeps the generation identity', async () => {
  const {client,calls}=setup(n=>n===1?Response.json({},{status:401}):Response.json({questions:[]}));
  await client('generate-homework',{topic:'Сын есім'},{deduplicate:true});
  assert.equal(calls[1].headers.Authorization,'Bearer refreshed');
  assert.equal(calls[0].body.requestId,calls[1].body.requestId);
});
test('account change during refresh cannot submit the former account request', async () => {
  const {client,calls}=setup(()=>Response.json({},{status:401}),{
    refreshSession:async()=>({user:{id:'different'},access_token:'new'})});
  await assert.rejects(client('generate-homework',{}, {deduplicate:true}),/Аккаунтқа/);
  assert.equal(calls.length,1);
});
test('non-JSON gateway failure gives a usable error and preserves recovery identity', async () => {
  const {client,values}=setup(()=>new Response('<html>Bad gateway</html>',{status:502}));
  await assert.rejects(client('generate-homework',{}, {deduplicate:true}),/Қызмет уақытша/);
  assert.equal(values.size,1);
  assert.doesNotMatch([...values.values()].join(''),/topic|materials|answers/);
});
test('terminal billing error clears the saved request and is never polled', async () => {
  const {client,values,calls}=setup(()=>Response.json({error:'Баланс аяқталды.',code:'billing_limit'},{status:402}));
  await assert.rejects(client('generate-homework',{}, {deduplicate:true}),/Баланс/);
  assert.equal(values.size,0);
  assert.equal(calls.length,1);
});
test('grading is never automatically repeated after an uncertain network response', async () => {
  const {client,calls}=setup(()=>{throw new TypeError('network')});
  await assert.rejects(client('grade-examples'),/Нәтижелер/);
  assert.equal(calls.length,1);
});
test('unavailable browser storage does not prevent generation', async () => {
  const {client}=setup(()=>Response.json({questions:[]}),{storage:{getItem(){throw Error()},setItem(){throw Error()}}});
  assert.deepEqual(await client('generate-homework',{}, {deduplicate:true}),{questions:[]});
});

test('different accounts never share an in-flight response',async()=>{
  let owner='first';const finish=[];
  const {client,calls}=setup(()=>new Promise(resolve=>finish.push(resolve)),{
    getSession:async()=>({user:{id:owner},access_token:owner})});
  const a=client('generate-homework',{});
  while(finish.length<1)await new Promise(resolve=>setImmediate(resolve));
  owner='second';const b=client('generate-homework',{});
  while(finish.length<2)await new Promise(resolve=>setImmediate(resolve));
  finish[0](Response.json({owner:'first'}));finish[1](Response.json({owner:'second'}));
  assert.equal((await a).owner,'first');assert.equal((await b).owner,'second');assert.equal(calls.length,2);
});
