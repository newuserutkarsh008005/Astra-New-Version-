// Gemini adapter (ADR 0012; Interactions API since 2026-12-17: generateContent is closed to new keys). Plain fetch, no SDK. Returns the model's JSON text plus token usage.
// Normalised errors: GeminiQuotaError (429 / RESOURCE_EXHAUSTED: wait long), GeminiUnavailableError
// (network, timeout, 5xx: retry), GeminiRejectedError (other 4xx: permanent). Never logs prompts.
const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const TIMEOUT_MS = 60 * 1000;

export class GeminiQuotaError extends Error {
  constructor(message = 'Gemini quota exhausted') { super(message); this.name = 'GeminiQuotaError'; }
}
export class GeminiUnavailableError extends Error {
  constructor(message = 'Gemini unavailable') { super(message); this.name = 'GeminiUnavailableError'; }
}
export class GeminiRejectedError extends Error {
  constructor(message = 'Gemini rejected the request') { super(message); this.name = 'GeminiRejectedError'; }
}

export function createGeminiClient({ apiKey, model, fetchImpl = fetch }) {
  if (!apiKey) throw new Error('Gemini API key is required');

  /** @returns {Promise<{text: string, inputTokens: number|null, outputTokens: number|null}>} */
  async function generateJson(prompt) {
    let res;
    try {
      res = await fetchImpl(BASE_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          model,
          input: prompt,
          generation_config: { temperature: 0.2 },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new GeminiUnavailableError();
    }
    if (res.status === 429) throw new GeminiQuotaError();
    if (res.status >= 500) throw new GeminiUnavailableError(`Gemini HTTP ${res.status}`);
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const code = body?.error?.status ?? body?.error?.code;
      if (code === 'RESOURCE_EXHAUSTED' || code === 'resource_exhausted') throw new GeminiQuotaError();
      if (code === 'service_unavailable') throw new GeminiUnavailableError('Gemini busy');
      throw new GeminiRejectedError(`Gemini HTTP ${res.status}`);
    }
    const raw = (body?.steps ?? [])
      .filter((st) => st.type === 'model_output')
      .flatMap((st) => st.content ?? [])
      .map((c) => c.text ?? '')
      .join('');
    // Strip a markdown fence if the model wraps its JSON in one.
    const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    return {
      text,
      inputTokens: body?.usage?.total_input_tokens ?? null,
      outputTokens: body?.usage?.total_output_tokens ?? null,
    };
  }

  return { provider: 'gemini', model, generateJson };
}
