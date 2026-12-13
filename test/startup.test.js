// Spawns the real server process: invalid config must exit non-zero; valid config must serve and
// shut down cleanly on SIGTERM. Runs from an empty temp directory so no .env file is loaded.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { needsDb, TEST_DATABASE_URL, TEST_SECRETS } from './helpers.js';

const SERVER = resolve(import.meta.dirname, '../src/server.js');
let cwd;
before(() => {
  cwd = mkdtempSync(join(tmpdir(), 'astra-startup-'));
});
after(() => rmSync(cwd, { recursive: true, force: true }));

function run(env) {
  const child = spawn(process.execPath, [SERVER], {
    cwd,
    env: { PATH: process.env.PATH, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d));
  child.stderr.on('data', (d) => (stderr += d));
  const exited = new Promise((res) => child.on('exit', (code, signal) => res({ code, signal })));
  return { child, exited, out: () => stdout, err: () => stderr };
}

describe('server startup', () => {
  it('exits non-zero and lists the invalid keys without their values', async () => {
    const secret = 'super-secret-not-a-db-url';
    const p = run({ DATABASE_URL: secret, JWT_ACCESS_SECRET: 'tiny' });
    const { code } = await p.exited;
    assert.equal(code, 1);
    assert.match(p.err(), /DATABASE_URL/);
    assert.match(p.err(), /FRONTEND_ORIGIN: is required/);
    assert.match(p.err(), /JWT_ACCESS_SECRET/);
    assert.ok(!p.err().includes(secret));
    assert.ok(!p.err().includes('tiny'));
  });

  it('serves /health and shuts down cleanly on SIGTERM', { ...needsDb, timeout: 15_000 }, async () => {
    const p = run({
      NODE_ENV: 'test',
      PORT: '0',
      LOG_LEVEL: 'info',
      FRONTEND_ORIGIN: 'http://localhost:5173',
      DATABASE_URL: TEST_DATABASE_URL,
      ...TEST_SECRETS,
    });

    const port = await new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error(`server did not start: ${p.err()}`)), 10_000);
      p.child.stdout.on('data', () => {
        const line = p.out().split('\n').find((l) => l.includes('server listening'));
        if (line) {
          clearTimeout(timer);
          res(JSON.parse(line).port);
        }
      });
    });

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
    const ready = await fetch(`http://127.0.0.1:${port}/ready`);
    assert.equal(ready.status, 200);

    p.child.kill('SIGTERM');
    const { code } = await p.exited;
    assert.equal(code, 0);
    assert.match(p.out(), /shutdown complete/);
  });
});
