// ADR 0014: sidereal chart calculation (pure, no database).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeChart, localToUtc, CALC_VERSION } from '../../../src/modules/customers/astro.js';

const base = { dateOfBirth: '1990-05-17', timeOfBirth: '06:45', birthTimeUnknown: false, latitude: 28.6139, longitude: 77.209, placeTimezone: 'Asia/Kolkata' };
const by = (r, n) => r.planets.find((p) => p.name === n);

describe('chart calculation', () => {
  it('converts local time with historical zone rules', () => {
    assert.equal(localToUtc('1990-05-17', '06:45', 'Asia/Kolkata').toISOString(), '1990-05-17T01:15:00.000Z');
    assert.equal(localToUtc('1943-06-01', '06:30', 'Asia/Kolkata').toISOString(), '1943-06-01T00:00:00.000Z', 'wartime +06:30');
    assert.equal(localToUtc('2024-07-01', '12:00', 'America/New_York').toISOString(), '2024-07-01T16:00:00.000Z', 'DST');
  });

  it('computes a known chart (Delhi, 1990-05-17 06:45 IST)', () => {
    const r = computeChart(base);
    assert.equal(r.calcVersion, CALC_VERSION);
    assert.ok(Math.abs(r.ayanamsa.degrees - 23.72) < 0.01);
    assert.equal(by(r, 'Sun').sign, 'Taurus');
    assert.ok(Math.abs(by(r, 'Sun').degreeInSign - 2.17) < 0.05);
    assert.equal(by(r, 'Moon').nakshatra, 'Shravana');
    assert.equal(by(r, 'Mercury').retrograde, true, 'Mercury retrograde May 1990');
    assert.equal(by(r, 'Saturn').retrograde, true);
    assert.equal(r.ascendant.sign, 'Taurus');
    assert.equal(by(r, 'Sun').house, 1);
    assert.equal(r.houses.length, 12);
    assert.equal(Math.round((by(r, 'Ketu').longitude - by(r, 'Rahu').longitude + 360) % 360), 180);
    assert.deepEqual(computeChart(base), r, 'deterministic');
  });

  it('returns planets only when birth time is unknown', () => {
    const r = computeChart({ ...base, timeOfBirth: null, birthTimeUnknown: true });
    assert.equal(r.ascendant, null);
    assert.equal(r.houses, null);
    assert.equal(r.planets.length, 9);
    assert.ok(r.planets.every((p) => p.house === undefined));
  });

  it('rejects incomplete place data with 409 and a bad zone with 422', () => {
    assert.equal(catchErr(() => computeChart({ ...base, latitude: null })).code, 'CHART_INCOMPLETE');
    assert.equal(catchErr(() => computeChart({ ...base, placeTimezone: 'Mars/Olympus' })).statusCode, 422);
  });
});

function catchErr(fn) { try { fn(); } catch (e) { return e; } throw new Error('expected throw'); }
