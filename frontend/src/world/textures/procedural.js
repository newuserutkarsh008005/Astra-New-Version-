import { CanvasTexture, ClampToEdgeWrapping, RepeatWrapping, SRGBColorSpace } from 'three';

/**
 * Procedural textures drawn once on a 2D canvas: no image downloads, tiny memory.
 * Every texture returned here must be disposed by its owner on unmount.
 */
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

/** Soft radial glow for an additive billboard: bright centre, long falloff to zero. */
export function glowTexture(size = 256) {
  const [c, g] = canvas(size, size);
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, 'rgba(255,236,200,1)');
  grad.addColorStop(0.08, 'rgba(255,214,150,0.75)');
  grad.addColorStop(0.25, 'rgba(244,199,122,0.22)');
  grad.addColorStop(0.55, 'rgba(200,150,80,0.05)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const SIGNS = ['♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓'];

/**
 * Engraving strip for a ring in polar UV space (u = angle, v = radius).
 * Returns { map, bump }: lighter metal with darker cut grooves, ticks and, optionally,
 * the twelve zodiac signs in their twelve sectors.
 */
export function engravingTextures({ glyphs = false, ticks = 72, base = '#a8823f' } = {}) {
  const W = 4096, H = 256;
  const [c, g] = canvas(W, H);
  const [bc, b] = canvas(W, H);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  b.fillStyle = '#fff'; b.fillRect(0, 0, W, H);

  // Fine brushed-metal streaks along the ring.
  for (let i = 0; i < 900; i++) {
    const y = Math.random() * H;
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,235,190' : '40,25,10'},${0.03 + Math.random() * 0.05})`;
    g.fillRect(Math.random() * W, y, 200 + Math.random() * 900, 1);
  }

  const cut = (fn) => { g.save(); b.save(); fn(g, 'rgba(30,18,6,0.85)'); fn(b, '#000'); g.restore(); b.restore(); };

  // Two concentric grooves near each edge.
  cut((ctx, col) => {
    ctx.fillStyle = col;
    for (const y of [H * 0.1, H * 0.16, H * 0.84, H * 0.9]) ctx.fillRect(0, y, W, 3);
  });
  // Graduation ticks: long every sector boundary, short in between.
  cut((ctx, col) => {
    ctx.fillStyle = col;
    for (let i = 0; i < ticks; i++) {
      const x = (i / ticks) * W;
      const major = i % (ticks / 12) === 0;
      ctx.fillRect(x, H * 0.16, major ? 4 : 2, major ? H * 0.68 : H * 0.14);
      if (!major) ctx.fillRect(x, H * 0.84 - H * 0.14, 2, H * 0.14);
    }
  });
  if (glyphs) {
    cut((ctx, col) => {
      ctx.fillStyle = col;
      ctx.font = `${Math.round(H * 0.42)}px "Segoe UI Symbol","Apple Symbols","Noto Sans Symbols",serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      SIGNS.forEach((s, i) => ctx.fillText(`${s}︎`, ((i + 0.5) / 12) * W, H * 0.5));
    });
  }

  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  const bump = new CanvasTexture(bc);
  for (const t of [map, bump]) { t.wrapS = RepeatWrapping; t.wrapT = ClampToEdgeWrapping; t.anisotropy = 4; }
  return { map, bump };
}

/** Banded gas-giant surface: midnight blue and teal with restrained bronze belts. */
export function planetTexture() {
  const W = 1024, H = 512;
  const [c, g] = canvas(W, H);
  const bands = ['#0d1c2b', '#16324a', '#1d4258', '#3a3a3c', '#6b4a2b', '#1b3a50', '#0f2233', '#24485c', '#57402a', '#13283b'];
  let y = 0;
  while (y < H) {
    const h = 8 + Math.random() * 46;
    g.fillStyle = bands[Math.floor(Math.random() * bands.length)];
    g.fillRect(0, y, W, h + 1);
    y += h;
  }
  // Soften bands into one another and add turbulent streaks.
  g.filter = 'blur(6px)';
  g.drawImage(c, 0, 0);
  g.filter = 'none';
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.6 ? '180,200,210' : '20,30,40'},${0.03 + Math.random() * 0.05})`;
    g.fillRect(Math.random() * W, Math.random() * H, 60 + Math.random() * 300, 1 + Math.random() * 2);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  return t;
}

/** Rewrites a RingGeometry's planar UVs into polar ones (u = angle around, v = inner→outer). */
export function polarUVs(geometry, inner, outer, repeat = 1) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const a = Math.atan2(y, x);
    uv.setXY(i, ((a / (Math.PI * 2) + 1) % 1) * repeat, (Math.hypot(x, y) - inner) / (outer - inner));
  }
  uv.needsUpdate = true;
  return geometry;
}
