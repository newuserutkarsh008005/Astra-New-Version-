// Cross-check against 30 reference charts generated offline with Swiss Ephemeris
// (Lahiri, mean node, whole-sign; Moshier mode). Only the output numbers are stored;
// Swiss Ephemeris is not a project dependency (ADR 0014).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeChart } from '../../../src/modules/customers/astro.js';

const refs = JSON.parse(fs.readFileSync(new URL('./fixtures-reference-charts.json', import.meta.url)));
const arcmin = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d) * 60; };
const TOL = 2; // arc-minutes

test('30 reference charts match Swiss Ephemeris within 2 arc-minutes, same sign and nakshatra', () => {
  for (const r of refs) {
    const c = computeChart({ ...r, birthTimeUnknown: false });
    const tag = `${r.place} ${r.dateOfBirth} ${r.timeOfBirth}`;
    assert.equal(c.utcInstant.slice(0, 16), r.utc.slice(0, 16), `${tag} UTC`);
    assert.ok(arcmin(c.ayanamsa.degrees, r.ayanamsa) < TOL, `${tag} ayanamsa`);
    const pairs = [['ASC', c.ascendant.longitude, r.ascendant],
      ...c.planets.map((p) => [p.name, p.longitude, r.planets[p.name.toUpperCase()]])];
    for (const [k, ours, ref] of pairs) {
      assert.ok(arcmin(ours, ref) < TOL, `${tag} ${k}: ${ours} vs ${ref}`);
      assert.equal(Math.floor(ours / 30), Math.floor(ref / 30), `${tag} ${k} sign`);
      assert.equal(Math.floor(ours / (360 / 27)), Math.floor(ref / (360 / 27)), `${tag} ${k} nakshatra`);
    }
  }
});
