// Sidereal (Vedic) chart calculation, ADR 0014. Pure and deterministic: the same chart view and
// CALC_VERSION always give the same output. Planet positions come from astronomy-engine (MIT);
// Lahiri ayanamsa, mean lunar node, Ascendant, whole-sign houses and nakshatras are computed here.
import { createRequire } from 'node:module';
import { conflict, validationError } from '../../core/errors/app-error.js';

// astronomy-engine ships its ESM build (esm/astronomy.js) without a "type":"module" marker, so
// runtimes without ESM syntax detection (Vercel) parse it as CommonJS and crash on `export`.
// Load the package's CommonJS entry explicitly; it is the same library and gives identical results.
const A = createRequire(import.meta.url)('astronomy-engine');

export const CALC_VERSION = 'astro-1';

const SIGNS = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
const NAKSHATRAS = ['Ashwini', 'Bharani', 'Krittika', 'Rohini', 'Mrigashira', 'Ardra', 'Punarvasu', 'Pushya', 'Ashlesha',
  'Magha', 'Purva Phalguni', 'Uttara Phalguni', 'Hasta', 'Chitra', 'Swati', 'Vishakha', 'Anuradha', 'Jyeshtha',
  'Mula', 'Purva Ashadha', 'Uttara Ashadha', 'Shravana', 'Dhanishta', 'Shatabhisha', 'Purva Bhadrapada', 'Uttara Bhadrapada', 'Revati'];
const BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'];
const NAK_SPAN = 360 / 27;
const RAD = Math.PI / 180;

const norm = (deg) => ((deg % 360) + 360) % 360;
const round = (deg) => Math.round(deg * 1e4) / 1e4;

/** Lahiri (Chitrapaksha) ayanamsa: 23.85282° at J2000 plus mean precession 50.2788"/year. */
export function lahiriAyanamsa(t) {
  return 23.85282 + (50.2788 / 3600) * (t.tt / 365.25);
}

/** Offset (ms) of an IANA zone from UTC at a UTC instant, from Intl's historical zone rules. */
function zoneOffset(timeZone, utcMs) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utcMs;
}

/** Local wall-clock time in an IANA zone to a UTC Date (two passes settle DST edges). */
export function localToUtc(date, time, timeZone) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let utc = wall - zoneOffset(timeZone, wall);
  utc = wall - zoneOffset(timeZone, utc);
  return new Date(utc);
}

function tropicalLongitude(body, t) {
  const vec = A.GeoVector(body, t, true);
  return norm(A.Ecliptic(vec).elon);
}

/** Mean ascending lunar node (Meeus 47.7), tropical. */
function meanNode(t) {
  const T = t.tt / 36525;
  return norm(125.04452 - 1934.136261 * T + 0.0020708 * T * T + (T * T * T) / 450000);
}

function ascendant(t, lat, lon) {
  const T = t.tt / 36525;
  const eps = (23.4392911 - 0.0130042 * T) * RAD;
  const ramc = norm(A.SiderealTime(t) * 15 + lon) * RAD;
  const asc = Math.atan2(Math.cos(ramc), -(Math.sin(ramc) * Math.cos(eps) + Math.tan(lat * RAD) * Math.sin(eps)));
  return norm(asc / RAD);
}

function place(longitude) {
  const nak = Math.floor(longitude / NAK_SPAN);
  return {
    longitude: round(longitude),
    sign: SIGNS[Math.floor(longitude / 30)],
    degreeInSign: round(longitude % 30),
    nakshatra: NAKSHATRAS[nak],
    pada: Math.floor((longitude - nak * NAK_SPAN) / (NAK_SPAN / 4)) + 1,
  };
}

/** Computes the sidereal chart for a birth chart view (customers toChartView or a booking snapshot). */
export function computeChart(view) {
  if (view.latitude == null || view.longitude == null || !view.placeTimezone) {
    throw conflict('CHART_INCOMPLETE', 'Birth chart needs latitude, longitude and timezone to be computed');
  }
  const timeKnown = !view.birthTimeUnknown && Boolean(view.timeOfBirth);
  let utc;
  try {
    utc = localToUtc(view.dateOfBirth, timeKnown ? view.timeOfBirth : '12:00', view.placeTimezone);
  } catch {
    throw validationError([{ path: ['placeTimezone'], message: 'Unknown IANA timezone' }]);
  }
  const t = A.MakeTime(utc);
  const ayanamsa = lahiriAyanamsa(t);
  const sidereal = (trop) => norm(trop - ayanamsa);

  const planets = BODIES.map((name) => {
    const lon = sidereal(tropicalLongitude(name, t));
    const retrograde = name === 'Sun' || name === 'Moon' ? false
      : norm(tropicalLongitude(name, t.AddDays(0.5)) - tropicalLongitude(name, t.AddDays(-0.5)) + 180) - 180 < 0;
    return { name, ...place(lon), retrograde };
  });
  const rahu = sidereal(meanNode(t));
  planets.push({ name: 'Rahu', ...place(rahu), retrograde: true });
  planets.push({ name: 'Ketu', ...place(norm(rahu + 180)), retrograde: true });

  let asc = null;
  let houses = null;
  if (timeKnown) {
    asc = place(sidereal(ascendant(t, view.latitude, view.longitude)));
    const ascSign = SIGNS.indexOf(asc.sign);
    houses = SIGNS.map((_, i) => ({ house: i + 1, sign: SIGNS[(ascSign + i) % 12] }));
    for (const p of planets) p.house = ((SIGNS.indexOf(p.sign) - ascSign + 12) % 12) + 1;
  }

  return {
    calcVersion: CALC_VERSION,
    zodiac: 'SIDEREAL',
    ayanamsa: { name: 'LAHIRI', degrees: round(ayanamsa) },
    houseSystem: timeKnown ? 'WHOLE_SIGN' : null,
    birthTimeKnown: timeKnown,
    utcInstant: utc.toISOString(),
    ascendant: asc,
    houses,
    planets,
    notes: timeKnown ? [] : ['Birth time unknown: positions computed for local noon; Moon may be off by up to ~6°; no Ascendant or houses.'],
  };
}
