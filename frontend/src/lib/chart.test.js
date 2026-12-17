import { describe, it, expect } from 'vitest';
import { EMPTY_CHART_FORM, CHART_FIELDS, CHART_ERRORS, chartToForm, validateChartForm, formatCoord, chartMissing } from './chart.js';
import { ApiError, describeError } from './api/errors.js';

const good = { ...EMPTY_CHART_FORM, label: 'Me', fullName: 'A B', dateOfBirth: '1990-05-01', timeOfBirth: '06:30', placeText: 'Pune' };

describe('validateChartForm', () => {
  it('builds a payload with nulls for blanks', () => {
    const { errors, payload } = validateChartForm(good);
    expect(errors).toEqual({});
    expect(payload).toEqual({ label: 'Me', fullName: 'A B', dateOfBirth: '1990-05-01', timeOfBirth: '06:30', birthTimeUnknown: false, placeText: 'Pune', latitude: null, longitude: null, placeTimezone: null });
  });
  it('drops time when unknown', () => {
    expect(validateChartForm({ ...good, timeOfBirth: '', birthTimeUnknown: true }).payload.timeOfBirth).toBeNull();
  });
  it('requires fields and both coordinates', () => {
    const { errors, payload } = validateChartForm({ ...EMPTY_CHART_FORM, latitude: '18.5' });
    expect(payload).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(['dateOfBirth', 'fullName', 'label', 'longitude', 'placeText', 'timeOfBirth']);
  });
  it('rejects out-of-range coordinates and old dates', () => {
    const { errors } = validateChartForm({ ...good, latitude: '91', longitude: '10', dateOfBirth: '1899-12-31' });
    expect(errors.latitude).toBeTruthy();
    expect(errors.dateOfBirth).toBeTruthy();
  });
  it('round-trips a chart view', () => {
    const c = { label: 'X', fullName: 'Y', dateOfBirth: '2000-01-01', timeOfBirth: null, birthTimeUnknown: true, placeText: 'Z', latitude: 1.5, longitude: -2, placeTimezone: 'Asia/Kolkata' };
    expect(validateChartForm(chartToForm(c)).payload).toEqual({ ...c });
  });
});

describe('chart display helpers', () => {
  it('formats coordinates', () => {
    expect(formatCoord(18.52, -73.85)).toBe('18.52°N 73.85°W');
    expect(formatCoord(null, 1)).toBeNull();
  });
  it('lists missing data', () => {
    expect(chartMissing({ birthTimeUnknown: true, latitude: null, longitude: null, placeTimezone: null })).toEqual(['birth time', 'coordinates', 'time zone']);
  });
});

describe('chart payload contract', () => {
  const ok = { ...EMPTY_CHART_FORM, label: 'Me', fullName: 'A B', dateOfBirth: '1990-05-01', timeOfBirth: '08:30', placeText: 'Pune' };
  it('sends exactly the documented fields, nothing more', () => {
    const { payload } = validateChartForm({ ...ok, extra: 'x', id: 'y' });
    expect(Object.keys(payload).sort()).toEqual([...CHART_FIELDS].sort());
  });
  it('rejects impossible dates and unknown time zones', () => {
    expect(validateChartForm({ ...ok, dateOfBirth: '1990-02-30' }).errors.dateOfBirth).toBeTruthy();
    expect(validateChartForm({ ...ok, dateOfBirth: '1899-12-31' }).errors.dateOfBirth).toBeTruthy();
    expect(validateChartForm({ ...ok, placeTimezone: 'Mars/Base' }).errors.placeTimezone).toBeTruthy();
    expect(validateChartForm({ ...ok, placeTimezone: ' Asia/Kolkata ' }).payload.placeTimezone).toBe('Asia/Kolkata');
  });
  it('maps a 409 CHART_IN_USE delete to the upcoming-session copy', () => {
    const err = new ApiError({ status: 409, code: 'CHART_IN_USE', message: 'server text' });
    expect(CHART_ERRORS.CHART_IN_USE).toMatch(/upcoming session/);
    expect(describeError(err, CHART_ERRORS)).toBe(CHART_ERRORS.CHART_IN_USE);
  });
});
