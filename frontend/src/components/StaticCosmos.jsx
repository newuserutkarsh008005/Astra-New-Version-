// Honest still composition: shown while the 3D chunk loads and permanently when WebGL is unavailable.
const STARS = Array.from({ length: 90 }, (_, i) => {
  const r = (n) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  return { x: r(1) * 1600, y: r(2) * 900, s: 0.4 + r(3) * 1.1, o: 0.25 + r(4) * 0.6 };
});

export default function StaticCosmos({ className }) {
  return (
    <svg className={className} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" role="img" aria-label="">
      <defs>
        <radialGradient id="sc-neb" cx="50%" cy="45%" r="60%">
          <stop offset="0" stopColor="#c9a15a" stopOpacity="0.35" />
          <stop offset="0.5" stopColor="#2a1d0e" stopOpacity="0.4" />
          <stop offset="1" stopColor="#03050d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="sc-body" cx="35%" cy="35%" r="75%">
          <stop offset="0" stopColor="#ecd8ac" />
          <stop offset="0.55" stopColor="#9c7a4c" />
          <stop offset="1" stopColor="#140e08" />
        </radialGradient>
        <clipPath id="sc-front"><rect x="0" y="405" width="1600" height="495" /></clipPath>
      </defs>
      <rect width="1600" height="900" fill="#03050d" />
      <rect width="1600" height="900" fill="url(#sc-neb)" />
      {STARS.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.s} fill="#f5eddc" opacity={s.o} />)}
      {/* Saturn: back half of the ring, the planet, then the front half over it. */}
      <g transform="rotate(-18 800 420)">
        <ellipse cx="800" cy="420" rx="330" ry="70" fill="none" stroke="#c9a66e" strokeOpacity="0.55" strokeWidth="38" />
        <circle cx="800" cy="420" r="120" fill="url(#sc-body)" />
        <ellipse cx="800" cy="420" rx="330" ry="70" fill="none" stroke="#d8b880" strokeOpacity="0.7" strokeWidth="38" clipPath="url(#sc-front)" />
      </g>
    </svg>
  );
}
