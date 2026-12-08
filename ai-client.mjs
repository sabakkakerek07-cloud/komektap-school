// Recover the same generation after a lost connection without storing its materials or answers.
export function createAIClient({ url, key, getSession, refreshSession, storage,
  fetcher = (...args) => fetch(...args), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = () => Date.now(), budgetMs = 140000 }) {
  const inFlight = new Map();
  async function run(path, payload, deduplicate, initialSession) {
    let session = initialSession;
    if (!session) throw new Error('Аккаунтқа қайта кіріңіз.');
    const owner = session.user.id;
    let storageKey, requestId;
    if (deduplicate) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
      const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      storageKey = 'komektap-ai-v1:' + owner + ':' + hash;
      try {
        const saved = JSON.parse(storage?.getItem(storageKey) ?? 'null');
        if (saved?.expires > now() && /^[0-9a-f-]{36}$/i.test(saved.id)) requestId = saved.id;
      } catch { /* Storage can be unavailable in a private browser session. */ }
      requestId ||= crypto.randomUUID();
      try { storage?.setItem(storageKey, JSON.stringify({ id: requestId, expires: now() + 15 * 60000 })); } catch {}
    }
    const clear = () => { try { if (storageKey) storage?.removeItem(storageKey); } catch {} };
    const deadline = now() + budgetMs;
    let refreshed = false, networkRetries = 0;
    while (now() < deadline) {
      let response, result;
      try {
        response = await fetcher(url + '/functions/v1/' + path, {
          method: 'POST', signal: AbortSignal.timeout(Math.max(1, Math.min(110000, deadline - now()))),
          headers: { Authorization: 'Bearer ' + session.access_token, apikey: key, 'Content-Type': 'application/json' },
          body: JSON.stringify(deduplicate ? { ...payload, requestId } : payload),
        });
        const body = await response.text();
        try { result = JSON.parse(body); } catch { result = null; }
      } catch {
        // Only generation has a durable server-side identity. Never blindly repeat grading.
        if (deduplicate && networkRetries++ < 1 && now() + 1000 < deadline) { await sleep(1000); continue; }
        throw new Error(deduplicate
          ? 'Байланыс үзілді. Қайта бассаңыз, алдыңғы генерация тексеріледі.'
          : 'Байланыс үзілді. Нәтижелер бөлімін қайта тексеріңіз.');
      }
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        session = await refreshSession();
        if (!session || session.user.id !== owner) throw new Error('Аккаунтқа қайта кіріңіз.');
        continue;
      }
      if (deduplicate && response.status === 202 && result?.pending && result.requestId === requestId) {
        const delay = Math.min(5000, Math.max(1000, Number(result.retryAfter || 2) * 1000));
        if (now() + delay >= deadline) break;
        await sleep(delay);
        continue;
      }
      if (!response.ok || !result || typeof result !== 'object' || Array.isArray(result)) {
        // A structured terminal response was saved server-side; the next manual try starts a new job.
        // Keep the identity for storage/transport errors, where completion may still be in progress.
        if (result?.code && result.code !== 'database_unavailable' && result.code !== 'lease_expired') clear();
        const error = new Error(result?.error || (response.status === 401 ? 'Аккаунтқа қайта кіріңіз.'
          : 'Қызмет уақытша жауап бермеді. Біраздан кейін қайта байқап көріңіз.'));
        error.code = result?.code;
        error.requestId = result?.requestId || requestId;
        throw error;
      }
      clear();
      return result;
    }
    throw new Error('Генерация әлі аяқталмады. Қайта бассаңыз, сол сұраудың күйі тексеріледі.');
  }
  return async (path, payload = {}, { deduplicate = false } = {}) => {
    const initialSession = await getSession();
    if (!initialSession) throw new Error('Аккаунтқа қайта кіріңіз.');
    const key = initialSession.user.id + ':' + path + ':' + JSON.stringify(payload);
    if (inFlight.has(key)) return inFlight.get(key);
    const promise = run(path, payload, deduplicate, initialSession).finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
    return promise;
  };
}
