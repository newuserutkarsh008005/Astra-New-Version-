// North Indian (diamond) chart layout for whole-sign houses.
// House 1 is the top-centre diamond; houses run counter-clockwise.
export const SIGNS = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
const ABBR = { Sun: 'Su', Moon: 'Mo', Mars: 'Ma', Mercury: 'Me', Jupiter: 'Ju', Venus: 'Ve', Saturn: 'Sa', Rahu: 'Ra', Ketu: 'Ke' };

export const signIndex = (s) => SIGNS.findIndex((n) => n.toLowerCase() === String(s ?? '').toLowerCase());
export const abbr = (body) => ABBR[body] ?? String(body ?? '').slice(0, 2);

// Returns 12 houses: { house, sign (1–12), planets: [{ label, retrograde }] }.
// Without an ascendant sign, returns null.
export function kundliHouses(ascSign, planets = []) {
  const a = signIndex(ascSign);
  if (a < 0) return null;
  const houses = Array.from({ length: 12 }, (_, i) => ({ house: i + 1, sign: ((a + i) % 12) + 1, planets: [] }));
  for (const p of planets) {
    const s = signIndex(p.sign);
    if (s < 0) continue;
    const h = ((s - a + 12) % 12);
    houses[h].planets.push({ label: abbr(p.body ?? p.name), retrograde: Boolean(p.retrograde) });
  }
  return houses;
}

// Polygon points and label anchor per house on a W×W square.
export function housePolys(W = 300) {
  const h = W / 2, q = W / 4, t = (3 * W) / 4;
  const P = { TL: [0, 0], TR: [W, 0], BR: [W, W], BL: [0, W], T: [h, 0], R: [W, h], B: [h, W], L: [0, h], C: [h, h], q1: [q, q], q2: [t, q], q3: [t, t], q4: [q, t] };
  const shapes = [
    ['T', 'q2', 'C', 'q1'], ['TL', 'T', 'q1'], ['TL', 'q1', 'L'], ['L', 'q1', 'C', 'q4'],
    ['L', 'q4', 'BL'], ['BL', 'q4', 'B'], ['B', 'q4', 'C', 'q3'], ['B', 'q3', 'BR'],
    ['BR', 'q3', 'R'], ['R', 'q3', 'C', 'q2'], ['R', 'q2', 'TR'], ['TR', 'q2', 'T'],
  ];
  return shapes.map((keys) => {
    const pts = keys.map((k) => P[k]);
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    return { points: pts.map((p) => p.join(',')).join(' '), cx, cy, diamond: pts.length === 4 };
  });
}
