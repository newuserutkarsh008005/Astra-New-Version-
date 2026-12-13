// Module-boundary check (ARCHITECTURE.md §4, docs/architecture/MODULES.md).
// 1. Code outside a module reaches it only through its public entry point, modules/<name>/index.js.
// 2. Infrastructure (config, core, database, integrations) never imports from modules/.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../src');
const INFRASTRUCTURE = ['config', 'core', 'database', 'integrations'];
const SPECIFIER = /(?:\bimport\s[^'"]*?\bfrom\s*|\bexport\s[^'"]*?\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'generated' ? [] : sourceFiles(path);
    return entry.name.endsWith('.js') ? [path] : [];
  });
}

/** Relative imports of every source file, resolved to paths under src/ ("modules/auth/index.js"). */
function relativeImports() {
  return sourceFiles(SRC).flatMap((file) => {
    const from = relative(SRC, file).split(sep).join('/');
    return [...readFileSync(file, 'utf8').matchAll(SPECIFIER)]
      .map((match) => match[1])
      .filter((spec) => spec.startsWith('.'))
      .map((spec) => ({ from, to: relative(SRC, resolve(dirname(file), spec)).split(sep).join('/') }));
  });
}

/** The module a src-relative path belongs to, or null. */
function moduleOf(path) {
  const parts = path.split('/');
  return parts[0] === 'modules' && parts.length > 2 ? parts[1] : null;
}

export function boundaryViolations(imports) {
  const violations = [];
  for (const { from, to } of imports) {
    const target = moduleOf(to);
    if (!target) continue;
    const top = from.split('/')[0];
    if (INFRASTRUCTURE.includes(top)) {
      violations.push(`${from} -> ${to}: infrastructure must not depend on modules`);
    } else if (moduleOf(from) !== target && to !== `modules/${target}/index.js`) {
      violations.push(`${from} -> ${to}: import modules/${target}/index.js instead`);
    }
  }
  return violations;
}

describe('module boundaries', () => {
  it('finds the imports it is meant to police', () => {
    const imports = relativeImports();
    assert.ok(imports.some(({ to }) => to === 'modules/auth/index.js'), 'scanner found no module imports');
  });

  it('has no deep imports between modules and no infrastructure -> module imports', () => {
    assert.deepEqual(boundaryViolations(relativeImports()), []);
  });

  it('flags a deep import, an infrastructure import, and allows same-module and index imports', () => {
    const violations = boundaryViolations([
      { from: 'modules/auth/service.js', to: 'modules/users/roles.js' },
      { from: 'core/middleware/x.js', to: 'modules/users/index.js' },
      { from: 'routes/index.js', to: 'modules/auth/service.js' },
      { from: 'modules/auth/service.js', to: 'modules/auth/audit.js' },
      { from: 'modules/auth/service.js', to: 'modules/users/index.js' },
      { from: 'routes/index.js', to: 'modules/auth/index.js' },
    ]);
    assert.equal(violations.length, 3);
    assert.match(violations[0], /modules\/auth\/service\.js -> modules\/users\/roles\.js/);
    assert.match(violations[1], /infrastructure/);
    assert.match(violations[2], /routes\/index\.js -> modules\/auth\/service\.js/);
  });
});
