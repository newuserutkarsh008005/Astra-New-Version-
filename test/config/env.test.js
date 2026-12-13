import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, EnvValidationError } from '../../src/config/env.js';

const minimal = {
  FRONTEND_ORIGIN: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://user:pw@localhost:5432/astra',
};

describe('loadConfig', () => {
  it('accepts the minimal Phase 1 configuration and applies defaults', () => {
    const config = loadConfig(minimal);
    assert.equal(config.nodeEnv, 'development');
    assert.equal(config.port, 3000);
    assert.equal(config.logLevel, 'info');
    assert.equal(config.trustProxy, 0);
    assert.deepEqual(config.corsOrigins, ['http://localhost:5173']);
    assert.equal(config.database.poolMax, 5);
    assert.equal(config.gemini.model, 'gemini-2.5-flash');
    assert.ok(Object.isFrozen(config));
  });

  it('defaults trust proxy to one hop in production', () => {
    assert.equal(loadConfig({ ...minimal, NODE_ENV: 'production' }).trustProxy, 1);
  });

  it('treats blank values as unset', () => {
    const config = loadConfig({ ...minimal, PORT: '', GEMINI_API_KEY: '', ADMIN_EMAILS: '' });
    assert.equal(config.port, 3000);
    assert.equal(config.gemini.apiKey, undefined);
    assert.deepEqual(config.auth.adminEmails, []);
  });

  it('parses comma-separated origins and lower-cases email allow-lists', () => {
    const config = loadConfig({
      ...minimal,
      FRONTEND_ORIGIN: 'http://localhost:5173, https://astra.example.com',
      ADMIN_EMAILS: 'Owner@Example.com, ops@example.com',
    });
    assert.deepEqual(config.corsOrigins, ['http://localhost:5173', 'https://astra.example.com']);
    assert.deepEqual(config.auth.adminEmails, ['owner@example.com', 'ops@example.com']);
  });

  it('reports every missing required key', () => {
    assert.throws(
      () => loadConfig({}),
      (err) => {
        assert.ok(err instanceof EnvValidationError);
        const keys = err.issues.map((i) => i.key).sort();
        assert.deepEqual(keys, ['DATABASE_URL', 'FRONTEND_ORIGIN']);
        assert.match(err.message, /DATABASE_URL: is required/);
        return true;
      },
    );
  });

  it('names invalid keys without echoing their values', () => {
    const sensitive = 'mysql://admin:hunter2-very-secret@db.internal/prod';
    assert.throws(
      () =>
        loadConfig({
          ...minimal,
          DATABASE_URL: sensitive,
          JWT_ACCESS_SECRET: 'short-secret-value',
          TOKEN_ENCRYPTION_KEY: 'not-a-32-byte-key',
          PORT: 'abc-port-value',
          NODE_ENV: 'staging-xyz',
        }),
      (err) => {
        const keys = err.issues.map((i) => i.key).sort();
        assert.deepEqual(keys, ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'NODE_ENV', 'PORT', 'TOKEN_ENCRYPTION_KEY']);
        for (const value of [sensitive, 'hunter2', 'short-secret-value', 'not-a-32-byte-key', 'abc-port-value', 'staging-xyz']) {
          assert.ok(!err.message.includes(value), `message leaked a value`);
          assert.ok(!JSON.stringify(err.issues).includes(value), `issues leaked a value`);
        }
        return true;
      },
    );
  });

  it('validates later-phase keys when they are present', () => {
    const key = Buffer.alloc(32, 7).toString('base64');
    const config = loadConfig({ ...minimal, TOKEN_ENCRYPTION_KEY: key, JWT_ACCESS_SECRET: 'x'.repeat(32) });
    assert.equal(config.auth.tokenEncryptionKey, key);
    assert.throws(() => loadConfig({ ...minimal, SUPABASE_URL: 'not a url' }), EnvValidationError);
    assert.throws(() => loadConfig({ ...minimal, ADMIN_EMAILS: 'owner@example.com, nope' }), EnvValidationError);
  });

  it('rejects a trust proxy value that would trust every hop', () => {
    assert.throws(() => loadConfig({ ...minimal, TRUST_PROXY: 'true' }), EnvValidationError);
  });
});
