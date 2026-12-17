// Gemini adapter: Interactions API request shape, response parsing and error mapping (fake fetch).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGeminiClient, GeminiQuotaError, GeminiUnavailableError, GeminiRejectedError,
} from '../../../src/integrations/gemini/client.js';

const reply = (status, body) => async () => ({ status, ok: status < 400, json: async () => body });

describe('gemini client', () => {
  it('posts to the Interactions API and returns model_output text and usage', async () => {
    let seen;
    const fetchImpl = async (url, init) => {
      seen = { url, init };
      return reply(200, {
        status: 'completed',
        usage: { total_input_tokens: 8, total_output_tokens: 10 },
        steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: '```json\n{"ok":true}\n```' }] }],
      })();
    };
    const c = createGeminiClient({ apiKey: 'k', model: 'm1', fetchImpl });
    const r = await c.generateJson('p');
    assert.equal(seen.url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
    const body = JSON.parse(seen.init.body);
    assert.equal(body.model, 'm1');
    assert.equal(body.input, 'p');
    assert.equal(seen.init.headers['x-goog-api-key'], 'k');
    assert.deepEqual(JSON.parse(r.text), { ok: true });
    assert.equal(r.inputTokens, 8);
    assert.equal(r.outputTokens, 10);
  });

  it('maps errors', async () => {
    const mk = (s, b) => createGeminiClient({ apiKey: 'k', model: 'm', fetchImpl: reply(s, b) });
    await assert.rejects(mk(429, {}).generateJson('p'), GeminiQuotaError);
    await assert.rejects(mk(503, {}).generateJson('p'), GeminiUnavailableError);
    await assert.rejects(mk(400, { error: { code: 'resource_exhausted' } }).generateJson('p'), GeminiQuotaError);
    await assert.rejects(mk(400, { error: { code: 'service_unavailable' } }).generateJson('p'), GeminiUnavailableError);
    await assert.rejects(mk(404, { error: { code: 'not_found' } }).generateJson('p'), GeminiRejectedError);
    const down = createGeminiClient({ apiKey: 'k', model: 'm', fetchImpl: async () => { throw new Error('net'); } });
    await assert.rejects(down.generateJson('p'), GeminiUnavailableError);
  });
});
