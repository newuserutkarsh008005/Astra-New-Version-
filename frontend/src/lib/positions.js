// Normalises a planet row from GET /customers/me/charts/:id/computed.
// API.md names the fields `body`/`signDegree`; the server currently sends `name`/`degreeInSign`.
export function planetRow(p) {
  const deg = p.degreeInSign ?? p.signDegree;
  return {
    body: p.body ?? p.name,
    sign: p.sign,
    degree: typeof deg === 'number' ? formatDeg(deg) : '—',
    nakshatra: p.nakshatra ? `${p.nakshatra}${p.pada ? ` ${p.pada}` : ''}` : '—',
    house: p.house ?? null,
    retrograde: Boolean(p.retrograde),
  };
}

export function formatDeg(d) {
  let whole = Math.floor(d);
  let min = Math.round((d - whole) * 60);
  if (min === 60) { whole += 1; min = 0; }
  return `${whole}°${String(min).padStart(2, '0')}′`;
}
