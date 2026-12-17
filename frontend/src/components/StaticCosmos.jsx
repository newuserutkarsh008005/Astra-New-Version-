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
        <radialGradient id="sc-core" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#fff8ec" />
          <stop offset="0.35" stopColor="#e9b98a" stopOpacity="0.55" />
          <stop offset="1" stopColor="#e9b98a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1600" height="900" fill="#03050d" />
      <rect width="1600" height="900" fill="url(#sc-neb)" />
      {STARS.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.s} fill="#f5eddc" opacity={s.o} />)}
      <circle cx="800" cy="405" r="150" fill="url(#sc-core)" />
    </svg>
  );
}
