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
    if (url.includes('komektap_generation_quota')) return json(true);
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
    if (url.includes('komektap_generation_quota')) return json(true);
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
      homework_id: 'homework', student: 'student', topic: 'Етістік', rule: 'Қимыл.',
      questions: [{ id: '1', prompt: 'Сөйлем құра', choices: null }],
      marking_key: { '1': { answer: 'Оқушы оқиды.', explanation: 'Етістік қимылды білдіреді.' } },
      answers: { '1': 'Оқушы оқиды.' },
    });
    if (url.includes('/rpc/komektap_ai_finish')) {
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
