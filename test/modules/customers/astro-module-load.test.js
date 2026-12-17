// Regression: astronomy-engine's esm/astronomy.js has no "type":"module" marker. Runtimes without
// ESM syntax detection (Vercel) parsed it as CommonJS ("Unexpected token 'export'"). astro.js must
// load and calculate with detection disabled.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const astro = fileURLToPath(new URL('../../../src/modules/customers/astro.js', import.meta.url));

describe('astro module loading', () => {
  it('loads and computes a chart without ESM syntax detection', () => {
    const script = `import(${JSON.stringify(astro)}).then((m) => {
      const r = m.computeChart({ dateOfBirth: '1990-05-17', timeOfBirth: '06:45', birthTimeUnknown: false,
        latitude: 28.6139, longitude: 77.209, placeTimezone: 'Asia/Kolkata' });
      process.stdout.write(JSON.stringify(r.planets.find((p) => p.name === 'Sun')));
    })`;
    const out = execFileSync(process.execPath, ['--no-experimental-detect-module', '--input-type=module', '-e', script], { encoding: 'utf8' });
    const sun = JSON.parse(out);
    assert.equal(sun.sign, 'Taurus');
  });
});
