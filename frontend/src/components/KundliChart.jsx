import { housePolys, kundliHouses, SIGNS } from '../lib/kundli.js';
import { useT } from '../i18n/LangProvider.jsx';

const W = 300;
const POLYS = housePolys(W);

// North Indian birth chart drawn from the /computed response (whole-sign houses).
export default function KundliChart({ ascendant, planets }) {
  const { t } = useT();
  const houses = kundliHouses(ascendant?.sign, planets);
  if (!houses) return null;
  const desc = houses.map((h) => `House ${h.house}, ${SIGNS[h.sign - 1]}${h.planets.length ? `: ${h.planets.map((p) => p.label).join(', ')}` : ''}`).join('. ');
  return (
    <figure className="kundli">
      <svg viewBox={`-2 -2 ${W + 4} ${W + 4}`} role="img" aria-label={`North Indian birth chart. ${desc}.`}>
        <rect x="0" y="0" width={W} height={W} className="k-frame" />
        {POLYS.map((p, i) => <polygon key={i} points={p.points} className={i === 0 ? 'k-house k-lagna' : 'k-house'} />)}
        {houses.map((h, i) => {
          const { cx, cy, diamond } = POLYS[i];
          const lines = h.planets;
          const step = diamond ? 15 : 12;
          const top = cy - ((lines.length - 1) * step) / 2 + (lines.length ? 6 : 0);
          return (
            <g key={h.house}>
              <text x={cx} y={lines.length ? top - step - 2 : cy + 4} className="k-sign">{h.sign}</text>
              {lines.map((p, j) => (
                <text key={p.label} x={cx} y={top + j * step} className="k-pl">{p.label}{p.retrograde && p.label !== 'Ra' && p.label !== 'Ke' ? '℞' : ''}</text>
              ))}
            </g>
          );
        })}
      </svg>
      <figcaption className="meta">{t('Lagna ({sign}) is the top diamond; houses run counter-clockwise. Numbers are signs (1 Aries … 12 Pisces).', { sign: ascendant.sign })}</figcaption>
    </figure>
  );
}
