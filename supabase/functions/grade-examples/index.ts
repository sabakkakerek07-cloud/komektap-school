import { meaningPolicy, matchesAnswer } from '../_shared/answer-policy.ts';
import { AIError, completeJSON, databaseJSON, publicFailure } from '../_shared/openai.ts';
// Invoke only from an authenticated teacher's result page. The browser never
// receives the OpenAI credential or the private answer key.
const origin = 'https://sabakkakerek07-cloud.github.io';
const origins = [origin, 'https://komektap.netlify.app', 'https://komektap.pages.dev'];
const cors = { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const url = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
async function rpc(name: string, args: Record<string, unknown>) {
  return databaseJSON(url + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
}
const clip = (value: unknown, max: number) => String(value ?? '').slice(0, max);

Deno.serve(async request => {
  const callerOrigin = request.headers.get('origin') ?? '';
  cors['Access-Control-Allow-Origin'] = origins.includes(callerOrigin) ? callerOrigin : origin;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  const requestId = crypto.randomUUID();
  const cronToken = request.headers.get('x-komektap-cron');
  let actor: string | null = null;
  try {
  if (cronToken) {
    try {
      if (cronToken.length !== 64 || !(await rpc('komektap_ai_cron_valid', { p_token: cronToken })))
        return reply(401, { error: 'unauthorized' });
    } catch { return reply(401, { error: 'unauthorized' }); }
  } else {
    if (!origins.includes(callerOrigin)) return reply(403, { error: 'forbidden' });
    const bearer = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!bearer) return reply(401, { error: 'unauthorized' });
    const identity = await fetch(`${url}/auth/v1/user`, { headers: { apikey: serviceKey, Authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(8000) });
    if (!identity.ok) return reply(401, { error: 'unauthorized' });
    const user = await identity.json();
    if (!user.id) return reply(401, { error: 'unauthorized' });
    actor = user.id;
  }
  } catch { return reply(503, { error: 'Аккаунтты тексеру қызметі уақытша жауап бермеді.', code: 'auth_unavailable' }); }

  let job: any;
  try {
    const key = Deno.env.get('OPENAI_API_KEY');
    if (!key) throw new AIError('provider_auth',503);
    job = await rpc('komektap_ai_claim', { p_teacher: actor });
    if (!job) return reply(200, { graded: 0, message: 'Қазір өңдеуге дайын жазбаша жұмыс жоқ. Кезектегі жұмыс қайта тексеру уақытын немесе қызмет лимитінің жаңаруын күтуі мүмкін.' });
    if (!Array.isArray(job.questions) || !job.questions.length || job.questions.length > 30)
      throw new AIError('invalid_output');
    const questions = job.questions.map((q: any) => ({
      id: clip(q.id, 16), question: clip(q.prompt, 2000),
      expected: clip(job.marking_key?.[q.id]?.answer, 2000),
      rubric: clip(job.marking_key?.[q.id]?.explanation, 2000),
      student: clip(job.answers?.[q.id], 4000),
      fixedScore: Array.isArray(q.choices) && q.choices.length > 0 ? (job.answers?.[q.id] === job.marking_key?.[q.id]?.answer ? 10 : 0) : null,
    }));
    const feedbackSchema = { type: 'object', additionalProperties: false, properties: {
      items: { type: 'array', minItems: questions.length, maxItems: questions.length,
        items: { type: 'object', additionalProperties: false, properties: {
          id: { type: 'string' }, score: { type: 'number', minimum: 0, maximum: 10 }, meaningCorrect: { type: 'boolean' },
          mistake: { type: 'string' }, explanation: { type: 'string' }, correction: { type: 'string' },
        }, required: ['id', 'score', 'meaningCorrect', 'mistake', 'explanation', 'correction'] } },
    }, required: ['items'] };
    const parsed = await completeJSON({ key, body: { model: 'gpt-6.1-terra', max_completion_tokens: 1200 + questions.length * 300,
        reasoning_effort: 'low',
        response_format: { type: 'json_schema', json_schema: { name: 'grading', strict: true, schema: feedbackSchema } },
        messages: [
          { role: 'system', content: meaningPolicy + ' Әр сұраққа дәл бір item қайтар. meaningCorrect толық мазмұндық дұрыстықты білдіреді. Дұрыс жауапқа score=10, mistake пен correction бос; explanation қысқа болсын. Түсіндірме жазылмағаны үшін немесе ұсақ емле қатесі үшін ұпай азайтпа. Қате не толық емес мазмұнда ғана score<10, mistake пен correction нақты болсын. fixedScore сан болса, ол тестте таңдалған нұсқаға қатысты және сол бағаны қолдан. Тек схемаға сай JSON қайтар.' },
          { role: 'user', content: JSON.stringify({ topic: clip(job.topic, 160), rule: clip(job.rule, 1200), questions }) },
        ] },
      deadline: Date.now() + 90000, timeoutMs: 43000, label: 'grade-examples', requestId });
    if (!parsed || !Array.isArray(parsed.items) || parsed.items.length !== questions.length) throw new AIError('invalid_output',502,true);
    const seen = new Set<string>();
    const feedback = parsed.items.map((item: any) => {
      if (!item || typeof item !== 'object') throw new AIError('invalid_output',502,true);
      const question = questions.find((q: any) => q.id === item.id);
      if (typeof item.meaningCorrect !== 'boolean' || !question || seen.has(item.id) || typeof item.score !== 'number' || !Number.isFinite(item.score)
          || item.score < 0 || item.score > 10 || typeof item.explanation !== 'string') throw new AIError('invalid_output',502,true);
      seen.add(item.id);
      const answered = Boolean(question.student.trim());
      const score = !answered ? 0 : question.fixedScore ?? (matchesAnswer(question.expected,question.student) || item.meaningCorrect === true ? 10 : item.score);
      const mistake = !answered ? 'Сұрақ бос қалдырылған.' : score === 10 ? '' : clip(item.mistake,700).trim() || 'Жауап күтілген жауаппен толық сәйкес емес.';
      const correction = score === 10 ? '' : question.fixedScore !== null ? question.expected :
        clip(item.correction,1500) || question.expected;
      return { question: question.question, response: question.student, answer: question.expected, score,
        mistake, correction, explanation: answered ? (clip(item.explanation.trim(),1000) || (score === 10 ? 'Жауап дұрыс.' : 'Дұрыс жауапты қараңыз.')) : 'Жауап берілмеген.', correct: score === 10 };
    });
    const score = feedback.reduce((sum: number, item: any) => sum + item.score, 0) / feedback.length;
    const completed = await rpc('komektap_ai_finish', { p_homework: job.homework_id, p_student: job.student,
      p_score: score, p_feedback: feedback, p_error: null });
    if (!completed) throw new AIError('database_unavailable',503,true);
    return reply(200, { graded: 1 });
  } catch (error) {
    const failure = publicFailure(error);
    console.warn(JSON.stringify({ event: 'grade-examples-failed', code: failure.body.code, requestId }));
    if (job?.homework_id) {
      try {
        await rpc('komektap_ai_finish', {
          p_homework: job.homework_id, p_student: job.student,
          p_score: null, p_feedback: null, p_error: failure.body.code,
        });
      } catch { /* Keep the original claim when the database is unreachable. */ }
    }
    return reply(failure.status, { ...failure.body, requestId });
  }
});
