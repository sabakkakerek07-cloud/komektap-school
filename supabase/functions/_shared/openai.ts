// Shared transport policy. Never log prompts, student answers, credentials or raw provider messages.
export class AIError extends Error {
  constructor(public code: string, public status = 502, public retryable = false,
    public retryAfterMs = 0) { super(code); this.name = 'AIError'; }
}

const billingCodes = new Set(['insufficient_quota', 'credit_balance_exhausted',
  'organization_spend_limit_exceeded', 'project_spend_limit_exceeded',
  'api_key_spend_limit_exceeded', 'organization_usage_limit_exceeded']);
export function retryAfterMs(value: string | null, now = Date.now()) {
  if (!value) return 0;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(0, Math.ceil(delay)) : 0;
}
export function providerError(status: number, body: any, retryAfter = 0) {
  const code = typeof body?.error?.code === 'string' ? body.error.code : '';
  const type = typeof body?.error?.type === 'string' ? body.error.type : '';
  if (status === 402 || billingCodes.has(code) || type === 'insufficient_quota')
    return new AIError('billing_limit', 402);
  if (status === 401 || status === 403) return new AIError('provider_auth', 503);
  if (status === 404) return new AIError('model_unavailable', 503);
  if (status === 400 || status === 422) return new AIError('provider_configuration', 503);
  if (status === 429) return new AIError('rate_limit', 429, true, retryAfter);
  if (status === 408 || status >= 500) return new AIError('provider_unavailable', 503, true, retryAfter);
  return new AIError('provider_rejected', 502);
}
export function publicFailure(error: unknown) {
  const failure = error instanceof AIError ? error : new AIError('internal_error', 503);
  const messages: Record<string, string> = {
    billing_limit: 'ЖИ қызметінің балансы немесе төлем лимиті аяқталды. Әкімшіге хабарласыңыз.',
    provider_auth: 'ЖИ қызметіне кіру рұқсаты жоқ. Әкімші баптауды тексеруі керек.',
    model_unavailable: 'Таңдалған ЖИ моделі қолжетімсіз. Әкімшіге хабарласыңыз.',
    provider_configuration: 'ЖИ қызметінің баптауын тексеру қажет. Әкімшіге хабарласыңыз.',
    rate_limit: 'ЖИ қызметі бос емес. Біраздан кейін қайта байқап көріңіз.',
    provider_unavailable: 'ЖИ қызметі уақытша жауап бермеді. Біраздан кейін қайта байқап көріңіз.',
    provider_timeout: 'ЖИ жауабын күту уақыты аяқталды. Қайта байқап көріңіз.',
    output_incomplete: 'ЖИ жауабы толық аяқталмады. Сұрақ санын азайтып, қайта байқап көріңіз.',
    output_refused: 'ЖИ осы сұрауға тапсырма құра алмады. Тақырып пен материалдарды тексеріңіз.',
    invalid_output: 'ЖИ жауабы тексеруден өтпеді. Қайта генерациялаңыз.',
    database_unavailable: 'Нәтижені сақтау қызметі уақытша қолжетімсіз. Қайта байқап көріңіз.',
  };
  return { status: failure.status, body: { error: messages[failure.code] ||
    'Сұрауды аяқтау мүмкін болмады. Қайта байқап көріңіз.', code: failure.code,
    retryable: failure.retryable, retryAfter: Math.ceil(failure.retryAfterMs / 1000) } };
}

type Options = { key: string; body: Record<string, any>; fallbackBody?: Record<string, any>;
  deadline: number; timeoutMs: number; fallbackTimeoutMs?: number; label: string; requestId: string;
  fetcher?: typeof fetch; sleep?: (ms: number) => Promise<void> };

export async function completeJSON(options: Options) {
  const started = Date.now();
  const fetcher = options.fetcher ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  let fallback = false;
  let last: AIError = new AIError('provider_timeout', 503, true);
  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = options.deadline - Date.now();
    if (remaining < 1000) throw last;
    let requestId = '';
    try {
      const response = await fetcher('https://api.openai.com/v1/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(Math.min(remaining,
          fallback ? options.fallbackTimeoutMs ?? options.timeoutMs : options.timeoutMs)),
        headers: { Authorization: 'Bearer ' + options.key, 'Content-Type': 'application/json',
          'X-Client-Request-Id': options.requestId },
        body: JSON.stringify(fallback ? options.fallbackBody ?? options.body : options.body),
      });
      requestId = response.headers.get('x-request-id')?.slice(0, 100) ?? '';
      // Reading the body is inside the deadline too; headers alone are not a completed request.
      const text = await response.text();
      let data: any;
      try { data = JSON.parse(text); }
      catch { throw response.ok ? new AIError('invalid_output') : providerError(response.status, null,
        retryAfterMs(response.headers.get('retry-after'))); }
      if (!response.ok) throw providerError(response.status, data,
        retryAfterMs(response.headers.get('retry-after')));
      const choice = data?.choices?.[0];
      if (choice?.message?.refusal || choice?.finish_reason === 'content_filter')
        throw new AIError('output_refused', 422);
      if (choice?.finish_reason === 'length') throw new AIError('output_incomplete', 422);
      if (choice?.finish_reason !== 'stop' || typeof choice?.message?.content !== 'string')
        throw new AIError('invalid_output');
      try {
        const parsed = JSON.parse(choice.message.content);
        console.info(JSON.stringify({event:'ai-completed',task:options.label,
          requestId:options.requestId,providerRequestId:requestId,
          requestedModel:(fallback?options.fallbackBody:options.body)?.model,
          model:typeof data.model==='string'?data.model:'unreported',fallback,
          attempt:attempt+1,durationMs:Date.now()-started,
          inputTokens:data.usage?.prompt_tokens,outputTokens:data.usage?.completion_tokens,
          cachedTokens:data.usage?.prompt_tokens_details?.cached_tokens}));
        return parsed;
      }
      catch { throw new AIError('invalid_output'); }
    } catch (error) {
      last = error instanceof AIError ? error : new AIError(
        error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)
          ? 'provider_timeout' : 'provider_unavailable', 503, true);
      console.warn(JSON.stringify({ event: options.label, code: last.code, attempt: attempt + 1,
        requestId: options.requestId, providerRequestId: requestId }));
      if (!last.retryable || attempt === 1) throw last;
      const delay = Math.max(last.retryAfterMs, 600 + Math.floor(Math.random() * 400));
      if (Date.now() + delay + 1000 >= options.deadline) throw last;
      await sleep(delay);
      fallback = Boolean(options.fallbackBody) && last.code !== 'rate_limit';
    }
  }
  throw last;
}

export async function databaseJSON(url: string, init: RequestInit) {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new AIError('database_unavailable', 503, true);
    return await response.json();
  } catch { throw new AIError('database_unavailable', 503, true); }
}
