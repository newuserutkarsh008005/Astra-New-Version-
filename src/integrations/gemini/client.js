// Gemini adapter (ADR 0012). Plain fetch, no SDK. Returns the model's JSON text plus token usage.
// Normalised errors: GeminiQuotaError (429 / RESOURCE_EXHAUSTED: wait long), GeminiUnavailableError
// (network, timeout, 5xx: retry), GeminiRejectedError (other 4xx: permanent). Never logs prompts.
const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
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
      res = await fetchImpl(`${BASE_URL}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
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
      if (body?.error?.status === 'RESOURCE_EXHAUSTED') throw new GeminiQuotaError();
      throw new GeminiRejectedError(`Gemini HTTP ${res.status}`);
    }
    const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return {
      text,
      inputTokens: body?.usageMetadata?.promptTokenCount ?? null,
      outputTokens: body?.usageMetadata?.candidatesTokenCount ?? null,
    };
  }

  return { provider: 'gemini', model, generateJson };
}
