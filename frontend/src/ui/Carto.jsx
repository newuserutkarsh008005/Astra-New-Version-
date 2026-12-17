/** Decorative cartographic ring (approved design). Purely ornamental: it encodes no astrology. */
export default function Carto({ size = 320, label }) {
  const c = size / 2, R = c - 6, r2 = R * 0.78, r3 = R * 0.42;
  const ticks = Array.from({ length: 72 }, (_, i) => {
    const a = (i * 5 * Math.PI) / 180, long = i % 6 === 0;
    const r0 = long ? R - 12 : R - 6;
    return <line key={i} x1={c + r0 * Math.cos(a)} y1={c + r0 * Math.sin(a)} x2={c + R * Math.cos(a)} y2={c + R * Math.sin(a)} strokeWidth={long ? 1.2 : 0.6} />;
  });
  const divs = Array.from({ length: 12 }, (_, i) => {
    const a = (i * 30 * Math.PI) / 180;
    return <line key={i} x1={c + r3 * Math.cos(a)} y1={c + r3 * Math.sin(a)} x2={c + r2 * Math.cos(a)} y2={c + r2 * Math.sin(a)} strokeDasharray="2 4" strokeWidth={0.6} />;
  });
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} fill="none" stroke="currentColor">
      <circle cx={c} cy={c} r={R} strokeWidth={1} />
      <circle cx={c} cy={c} r={r2} strokeWidth={0.8} />
      <circle cx={c} cy={c} r={r3} strokeWidth={0.8} opacity={0.7} />
      {ticks}
      {divs}
      <circle cx={c} cy={c} r={3} fill="currentColor" stroke="none" />
    </svg>
  );
}
