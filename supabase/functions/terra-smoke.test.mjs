// Run with: node --experimental-transform-types --test supabase/functions/terra-smoke.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const secrets = new Map([
  ['SUPABASE_URL', 'https://example.supabase.co'],
  ['SUPABASE_ANON_KEY', 'public-test-key'],
  ['SUPABASE_SERVICE_ROLE_KEY', 'private-test-key'],
  ['OPENAI_API_KEY', 'server-only-test-key'],
]);
const handlers = [];
globalThis.Deno = { env: { get: key => secrets.get(key) }, serve: handler => handlers.push(handler) };
await import('./generate-homework/index.ts');
await import('./grade-examples/index.ts');
const [generate, grade] = handlers;
const json = (value, status = 200) => Response.json(value, { status });

test('generation sends the Kazakh draft to Terra and rejects an empty account balance', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    if (url.includes('komektap_classes')) return json([{ id: 'class1', grade: 6 }]);
    if (url.includes('komektap_generation_begin')) return json({ status: 'claimed', request_id: 'request', lease_id: 'lease' });
    if (url.includes('komektap_generation_finish')) return json(true);
    if (url.includes('kk.wikipedia.org')) return json({ query: { pages: [] } });
    if (url === 'https://api.openai.com/v1/chat/completions') {
      const body = JSON.parse(init.body);
      calls.push({ url, body, authorization: init.headers.Authorization });
      return json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        rule: 'Етістік қимылды білдіреді.', period: '', objective: '', evidence: '',
        questions: [{ prompt: 'Сөйлемдегі етістікті тап: Оқушы жазды.', choices: ['жазды', 'оқушы'],
          answer: 'жазды', explanation: 'Жазды сөзі қимылды білдіреді.' }],
      }) } }] });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const request = () => new Request('https://example.supabase.co/functions/v1/generate-homework', {
    method: 'POST', headers: { authorization: 'Bearer teacher', 'content-type': 'application/json' },
    body: JSON.stringify({ classId: 'class1', topic: 'Етістік', count: 1, format: 'Тест', mode: 'choice' }),
  });
  const success = await generate(request());
  assert.equal(success.status, 200);
  assert.equal((await success.json()).questions[0].answer, 'жазды');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, 'gpt-6.1-terra');
  assert.equal(calls[0].body.response_format.json_schema.strict, true);
  assert.equal(calls[0].authorization, 'Bearer server-only-test-key');

  globalThis.fetch = async (url) => {
    if (url.includes('komektap_classes')) return json([{ id: 'class1', grade: 6 }]);
    if (url.includes('komektap_generation_begin')) return json({ status: 'claimed', request_id: 'request', lease_id: 'lease' });
    if (url.includes('komektap_generation_finish')) return json(true);
    if (url.includes('kk.wikipedia.org')) return json({ query: { pages: [] } });
    if (url === 'https://api.openai.com/v1/chat/completions')
      return json({ error: { code: 'insufficient_quota', message: 'Out of credits' } }, 429);
    throw new Error(`Unexpected request: ${url}`);
  };
  const emptyBalance = await generate(request());
  assert.equal(emptyBalance.status, 402);
  assert.match((await emptyBalance.json()).error, /балансы/);
});

test('written answers use only Terra and save the returned grade', async () => {
  let saved = null;
  globalThis.fetch = async (url, init) => {
    if (url.includes('/rpc/komektap_ai_cron_valid')) return json(true);
    if (url.includes('/rpc/komektap_ai_claim')) return json({
      homework_id: 'homework', student: 'student', lease_id: 'lease', attempts: 1, topic: 'Етістік', rule: 'Қимыл.',
      questions: [{ id: '1', prompt: 'Сөйлем құра', choices: null }],
      marking_key: { '1': { answer: 'Оқушы оқиды.', explanation: 'Етістік қимылды білдіреді.' } },
      answers: { '1': 'Оқушы оқиды.' },
    });
    if (url.includes('/rpc/komektap_ai_finish_claim')) {
      saved = JSON.parse(init.body);
      return json(true);
    }
    if (url === 'https://api.openai.com/v1/chat/completions') {
      const body = JSON.parse(init.body);
      assert.equal(body.model, 'gpt-6.1-terra');
      assert.equal(body.response_format.json_schema.strict, true);
      return json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        items: [{ id: '1', score: 10, mistake: '', explanation: 'Оқиды — дұрыс етістік.', correction: '' }],
      }) } }] });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const response = await grade(new Request('https://example.supabase.co/functions/v1/grade-examples', {
    method: 'POST', headers: { 'x-komektap-cron': 'a'.repeat(64) },
  }));
  assert.equal(response.status, 200);
  assert.equal(saved.p_score, 10);
  assert.equal(saved.p_feedback[0].correct, true);
});

test('grading still rejects missing, invalid and wrong-origin authentication before claiming any job',async()=>{
  let claims=0;
  globalThis.fetch=async url=>{
    if(url.includes('komektap_ai_cron_valid'))return json(false);
    if(url.includes('/auth/v1/user'))return json({},401);
    if(url.includes('komektap_ai_claim')){claims++;return json(null);}
    throw Error('Unexpected request');
  };
  const request=headers=>new Request('https://example/functions/v1/grade-examples',{method:'POST',headers});
  assert.equal((await grade(request({'origin':'https://wrong.example',authorization:'Bearer bad'}))).status,403);
  assert.equal((await grade(request({'origin':'https://sabakkakerek07-cloud.github.io'}))).status,401);
  assert.equal((await grade(request({'origin':'https://sabakkakerek07-cloud.github.io',authorization:'Bearer bad'}))).status,401);
  assert.equal((await grade(request({'x-komektap-cron':'bad'}))).status,401);
  assert.equal((await grade(request({'x-komektap-cron':'a'.repeat(64)}))).status,401);
  assert.equal(claims,0);
});

const draftRequest = (payload = {}, body) => new Request('https://example.supabase.co/functions/v1/generate-homework', {
  method:'POST', headers:{authorization:'Bearer teacher','content-type':'application/json'},
  body:body ?? JSON.stringify({classId:'class1',topic:'Етістік',count:1,format:'Тест',mode:'choice',...payload}),
});
function generationFetch({begin, draft, searchFails = false, onSave = () => {}} = {}) {
  let providerCalls=0;
  globalThis.fetch=async (url,init)=>{
    if(url.includes('komektap_classes'))return json([{id:'class1',grade:6}]);
    if(url.includes('komektap_generation_begin'))return json(begin ?? {status:'claimed',request_id:'request',lease_id:'lease'});
    if(url.includes('komektap_generation_finish')){onSave(JSON.parse(init.body));return json(true);}
    if(url.includes('kk.wikipedia.org')){if(searchFails)throw Error('offline');return json({query:{pages:[]}});}
    if(url.includes('api.openai.com')){
      providerCalls++;
      return json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(draft)}}]});
    }
    throw Error('Unexpected URL');
  };
  return ()=>providerCalls;
}
test('malformed input is a 400, not an internal generation failure',async()=>{
  for(const body of ['broken json','null','[]'])assert.equal((await generate(draftRequest({},body))).status,400);
});
test('saved generation is returned without another provider charge',async()=>{
  const calls=generationFetch({begin:{status:'completed',http_status:200,result:{rule:'Сақталған жоба',questions:[]}}});
  const response=await generate(draftRequest());
  assert.equal(response.status,200);
  assert.equal((await response.json()).rule,'Сақталған жоба');
  assert.equal(calls(),0);
});
test('an in-progress duplicate returns a pollable identity without calling the model',async()=>{
  const requestId='11111111-1111-4111-8111-111111111111';
  const calls=generationFetch({begin:{status:'running'}});
  const response=await generate(draftRequest({requestId}));
  assert.equal(response.status,202);
  assert.deepEqual(await response.json(),{pending:true,requestId,retryAfter:2});
  assert.equal(calls(),0);
});

test('busy generation pool waits without calling the model or reserving another result',async()=>{
  const requestId='11111111-1111-4111-8111-111111111111';
  const calls=generationFetch({begin:{status:'busy'}});
  const response=await generate(draftRequest({requestId}));
  assert.equal(response.status,202);assert.equal((await response.json()).queued,true);assert.equal(calls(),0);
});
test('provider cooldown stops new generation but cached work remains readable',async()=>{
  const calls=generationFetch({begin:{status:'paused'}});
  const response=await generate(draftRequest());
  assert.equal(response.status,503);assert.equal((await response.json()).code,'provider_cooling_down');assert.equal(calls(),0);
});
test('legitimate questions with a common introductory phrase are accepted and saved',async()=>{
  let saved;
  const draft={rule:'Етістік қимылды білдіреді.',period:'',objective:'',evidence:'',questions:
    ['жазды','оқыды','келді','барды'].map(word=>({prompt:'Сөйлемдегі қимылды білдіретін сөзді тап: Бала '+word+'.',
      choices:[word,'бала'],answer:word,explanation:'Қимылды білдіретін сөз — етістік.'}))};
  generationFetch({draft,searchFails:true,onSave:value=>saved=value});
  const response=await generate(draftRequest({count:4}));
  assert.equal(response.status,200);
  const result=await response.json();
  assert.match(result.searchNote,/қолжетімсіз/);
  assert.equal(saved.p_status,200);
  assert.equal(saved.p_result.questions.length,4);
  assert.ok(new Set(result.questions.map(q=>q.choices.indexOf(q.answer))).size>1);
});
test('duplicate question content is still rejected',async()=>{
  const q={prompt:'Қимылды тап.',choices:['жазды','бала'],answer:'жазды',explanation:'Қимылды білдіреді.'};
  generationFetch({draft:{rule:'Ереже',questions:[q,q]}});
  const response=await generate(draftRequest({count:2}));
  assert.equal(response.status,502);
  assert.equal((await response.json()).code,'invalid_output');
});
test('empty choices on a written answer do not force a zero grade',async()=>{
  let saved;
  globalThis.fetch=async(url,init)=>{
    if(url.includes('komektap_ai_cron_valid'))return json(true);
    if(url.includes('komektap_ai_claim'))return json({homework_id:'h',student:'s',lease_id:'fenced',attempts:1,
      topic:'Етістік',questions:[{id:'q1',prompt:'Сөйлем құра.',choices:[]}],
      marking_key:{q1:{answer:'Бала оқиды.',explanation:'Етістікті қолдану.'}},answers:{q1:'Оқушы жазады.'}});
    if(url.includes('komektap_ai_finish_claim')){saved=JSON.parse(init.body);return json(true);}
    if(url.includes('api.openai.com'))return json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:[
      {id:'q1',score:10,mistake:'',correction:'',explanation:'Қимылды білдіретін етістік дұрыс қолданылған.'}]})}}]});
    throw Error('Unexpected URL');
  };
  const response=await grade(new Request('https://example/functions/v1/grade-examples',{
    method:'POST',headers:{'x-komektap-cron':'a'.repeat(64)}}));
  assert.equal(response.status,200);
  assert.equal(saved.p_score,10);
  assert.equal(saved.p_lease,'fenced');
});
