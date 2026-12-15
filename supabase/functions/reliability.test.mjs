import test from 'node:test';
import assert from 'node:assert/strict';
import { completeJSON, providerError, retryAfterMs } from './_shared/openai.ts';

const ok = value => Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }] });
const options = extra => ({ key: 'secret', body: { model: 'primary' }, fallbackBody: { model: 'fallback' },
  deadline: Date.now() + 10000, timeoutMs: 2000, label: 'test', requestId: 'safe-random-id',
  sleep: async () => {}, ...extra });

for (const code of ['insufficient_quota','credit_balance_exhausted','organization_spend_limit_exceeded',
  'project_spend_limit_exceeded','api_key_spend_limit_exceeded','organization_usage_limit_exceeded']) {
  test('billing error is terminal, not a transient 429: ' + code, async () => {
    let calls = 0;
    await assert.rejects(completeJSON(options({ fetcher: async () => {
      calls++; return Response.json({ error: { code } }, { status: 429 });
    } })), error => error.code === 'billing_limit' && error.status === 402 && !error.retryable);
    assert.equal(calls, 1);
  });
}
test('honors Retry-After, retries the same model for rate limiting', async () => {
  const bodies = [], waits = [];
  const result = await completeJSON(options({ sleep: async ms => waits.push(ms), fetcher: async (_, init) => {
    bodies.push(JSON.parse(init.body));
    return bodies.length === 1 ? Response.json({ error: { code: 'rate_limit_exceeded' } },
      { status: 429, headers: { 'retry-after': '2' } }) : ok({ done: true });
  } }));
  assert.deepEqual(result, { done: true });
  assert.equal(waits[0], 2000);
  assert.deepEqual(bodies.map(b => b.model), ['primary','primary']);
});
test('long Retry-After does not fit the deadline and is not retried early', async () => {
  let calls = 0;
  await assert.rejects(completeJSON(options({ fetcher: async () => {
    calls++; return Response.json({}, { status: 429, headers: { 'retry-after': '60' } });
  } })), e => e.code === 'rate_limit' && e.retryAfterMs === 60000);
  assert.equal(calls, 1);
});
test('HTTP-date Retry-After is parsed', () => {
  const now = Date.parse('2026-12-08T10:00:00Z');
  assert.equal(retryAfterMs('Tue, 08 Dec 2026 10:00:05 GMT',now),5000);
  assert.equal(retryAfterMs('invalid',now),0);
});
test('temporary overload uses the configured fallback and keeps provider messages private', async () => {
  const models = [], logs = [], warn = console.warn;
  console.warn = line => logs.push(line);
  try {
    await completeJSON(options({ fetcher: async (_,init) => {
      models.push(JSON.parse(init.body).model);
      return models.length === 1 ? Response.json({ error: { message: 'PRIVATE STUDENT ANSWER secret' } },
        { status: 503, headers: { 'x-request-id': 'provider-id' } }) : ok({ done: true });
    } }));
    assert.deepEqual(models,['primary','fallback']);
    assert.match(logs.join(''),/provider-id/);
    assert.doesNotMatch(logs.join(''),/PRIVATE|secret/);
  } finally { console.warn = warn; }
});
test('transport timeout can recover through fallback', async () => {
  let calls = 0;
  assert.deepEqual(await completeJSON(options({ fetcher: async () => {
    if (++calls === 1) throw new DOMException('Timeout','TimeoutError');
    return ok({ recovered: true });
  } })), { recovered: true });
});
for (const [choice, code] of [
  [{ finish_reason: 'length', message: { content: '{}' } }, 'output_incomplete'],
  [{ finish_reason: 'stop', message: { refusal: 'No', content: null } }, 'output_refused'],
  [{ finish_reason: 'content_filter', message: {} }, 'output_refused'],
  [{ finish_reason: 'stop', message: { content: 'broken json' } }, 'invalid_output'],
]) test('rejects unusable output: ' + code, async () => {
  await assert.rejects(completeJSON(options({ fetcher: async () => Response.json({ choices: [choice] }) })),
    e => e.code === code && !e.retryable);
});
test('model and parameter errors require configuration instead of repeated requests', () => {
  assert.equal(providerError(404,{}).code,'model_unavailable');
  assert.equal(providerError(400,{}).code,'provider_configuration');
  assert.equal(providerError(401,{}).retryable,false);
});
