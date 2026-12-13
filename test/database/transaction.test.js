// withTransaction retry policy: unit tests with a stub client (no database).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { withTransaction } from '../../src/database/prisma.js';

function sqlError(code) {
  return Object.assign(new Error(`sqlstate ${code}`), { code, severity: 'ERROR' });
}

function stubClient(failures) {
  const calls = [];
  return {
    calls,
    async $transaction(fn, options) {
      calls.push(options);
      const failure = failures.shift();
      if (failure) throw failure;
      return fn('tx');
    },
  };
}

describe('withTransaction', () => {
  it('retries serialization failures and deadlocks, then returns the result', async () => {
    const client = stubClient([sqlError('40001'), sqlError('40P01')]);
    const result = await withTransaction(client, async (tx) => `done:${tx}`);
    assert.equal(result, 'done:tx');
    assert.equal(client.calls.length, 3);
  });

  it('gives up after the configured number of retries', async () => {
    const client = stubClient([sqlError('40001'), sqlError('40001'), sqlError('40001')]);
    await assert.rejects(withTransaction(client, async () => 'never', { retries: 1 }), { code: '40001' });
    assert.equal(client.calls.length, 2);
  });

  it('does not retry constraint violations', async () => {
    const client = stubClient([sqlError('23505')]);
    await assert.rejects(withTransaction(client, async () => 'never'), { code: '23505' });
    assert.equal(client.calls.length, 1);
  });

  it('passes isolation level and bounded timeouts to Prisma', async () => {
    const client = stubClient([]);
    await withTransaction(client, async () => null, { isolationLevel: 'Serializable', timeoutMs: 1234 });
    assert.deepEqual(client.calls[0], { isolationLevel: 'Serializable', maxWait: 2000, timeout: 1234 });
  });
});
