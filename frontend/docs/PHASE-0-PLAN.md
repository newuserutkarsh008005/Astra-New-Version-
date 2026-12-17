# ASTRA Landing — Phase 0: Audit & Design Plan

Status: **Proposed. Awaiting approval.** No code has been written.

## 1. Project audit

| Item | Finding |
|---|---|
| Frontend app | None. `frontend/` is new; this document is its only file. |
| Framework / deps | None installed. Stack proposed in §8. |
| Routing, tokens, components, assets | None exist. Everything is defined here. |
| API layer | Backend contract in `../docs/api/API.md`: `/api/v1`, `{ data }` envelope, CORS limited to `FRONTEND_ORIGIN`. |
| Public data the landing page can use | `GET /astrologer` → `{ displayName, bio, languages, updatedAt }` · `GET /availability/config` → price (paise), timezone, booking window · `GET /availability/slots?from&to` → `{ startsAt, endsAt, available }` |
| **Key constraint** | The backend serves **one astrologer**. There is no list of astrologers and no portrait, expertise, rating or credentials field. |
| Repo rule conflict | `CLAUDE.md` says "Backend only". You approved a `frontend/` folder here, so the Scope line in `CLAUDE.md` needs an exception for `frontend/`. Backend files will not be touched. |

**Missing API dependencies (documented here, not implemented):**
1. Astrologer portrait URL.
2. Astrologer expertise or specialisations.
3. A multi-astrologer list, if Chapter 03 should show more than one person.

Until these exist, Chapter 03 presents the one real astrologer with real name, bio and languages, and uses a designed monogram glyph in place of a portrait.

## 2. Skills used
- **frontend-design** and **impeccable**: direction, critique and audit.
- **threejs-fundamentals, -geometry, -materials, -lighting, -shaders, -postprocessing, -performance, -asset-pipeline, -react-three-fiber**: the scene.
- **gsap-core, gsap-scrolltrigger, gsap-timeline, gsap-react**: scroll choreography.
- **cinematic-scroll-storytelling**: pacing and Lenis smooth scroll.

## 3. Design direction: "The Orrery"
ASTRA is a **brass orrery floating in deep space**. An orrery is an instrument, which suits "technology plus human guidance", and it avoids mystic clichés. One mechanism carries the whole story:

- **Chapter 01:** you see the orrery whole.
- **Chapter 02:** the camera dives into its dial face, which becomes the celestial map.
- **Chapter 03:** you travel along one of its arms to the astrologer.
- **Chapter 04:** an armillary ring turns to face you and becomes the portal.
- **Chapter 05:** every ring closes back into the ASTRA mark.

The 3D object is the narrative, not decoration. The reference site (lab.dbit.one/atlas) informs only the pacing (long scrubbed camera moves, sparse type, environmental depth). No layout, assets or identity from it are used.

Brand signature: a hairline **meridian rule**. A thin gold arc carries metadata (for example `RA 04h 35m · DEC +16°`) as engraved instrument labels. It is used only where it labels something real.

## 4. Palette

| Token | HEX | Use |
|---|---|---|
| `void` | `#05060A` | Page and scene clear colour |
| `obsidian` | `#0B0D14` | Raised surfaces |
| `abyss-blue` | `#0E1A2E` | Fog and nebula base |
| `nebula-teal` | `#1C3A4A` | Nebula highlights (keeps us away from purple) |
| `champagne` | `#E8D3A2` | Primary gold: CTAs, key lines |
| `bronze` | `#A97142` | Metal shading, secondary accents |
| `ember` | `#D9A35B` | Emissive glow, bloom source |
| `starlight` | `#F2F0EA` | Primary text |
| `dust` | `#8C8A86` | Secondary text, metadata |
| `hairline` | `rgba(232,211,162,0.18)` | Rules, borders |

Gold covers less than 8% of any viewport. Body text is starlight on void (contrast ratio about 18:1). Dust on void is about 5.6:1, which passes AA.

## 5. Typography
- **Display:** *Cormorant Garamond* 300/500, set tight (−1% tracking) at very large sizes. Hero up to `clamp(4rem, 14vw, 13rem)`.
- **Sans:** *Manrope* 400/600 for UI and body text, 16–18px, line-height 1.6.
- **Metadata:** *JetBrains Mono* 400 at 11–12px with wide tracking, used only for real instrument labels.
- Self-hosted WOFF2 with `font-display: swap` and metric-matched fallbacks to protect CLS. Scale: 1.25 ratio.

## 6. Storyboard

| Ch | Scroll | Camera / scene | Copy & UI |
|---|---|---|---|
| 01 Enter | 0–100vh (pinned 150vh desktop) | Wide shot. The orrery slowly rotates and tilts towards the pointer (±6°, damped). Nebula volume, 3 distant planets, an asteroid band. Bloom on the ember parts. | `ASTRA` / YOUR UNIVERSE. YOUR STORY. / subline / *Explore Your Universe* (to Ch02) · *Meet Our Astrologer* (to Ch03) |
| 02 Discover | 150–350vh | Dolly into the dial. Rings flatten into a zodiac wheel; constellation lines draw in, house divisions fade up. | THE STARS HAVE A STORY. DISCOVER YOURS. Three short beats: share your birth details · ASTRA organises your chart data · an astrologer interprets it. No calculation claims. |
| 03 Guide | 350–520vh | Camera rides an orrery arm to a planet that becomes the astrologer's "world". | Profile panel from `GET /astrologer`: name, bio, language chips, the next 3 available slots from `/availability/slots`, session price from `/config`. Monogram glyph in place of a photo. |
| 04 Connect | 520–680vh | An armillary ring rotates face-on into a portal. Four nodes light up in sequence around it. | Choose your astrologer → Select your time → Book → Join by video (Google Meet). CTA: *Book a Consultation* (links to the future app route; no booking logic). |
| 05 Begin | 680–820vh | Camera pulls back. Planets spiral inward and the rings collapse into the ASTRA mark. | YOUR UNIVERSE IS WAITING. / *Begin Your Journey* → footer. |

Every sequence is numbered because it is a real sequence: chapters and booking steps.

## 7. Layout plans

**Desktop (1280–1440 and up):** the canvas is fixed full-viewport behind DOM sections. Copy sits in a 12-column grid, mostly columns 1–5, so the object breathes on the right. Navigation is a thin top bar: wordmark, chapter index (01–05 with progress), *Book* CTA.

**Tablet (768–1024):** the same scene at about 60% particle count with no volumetric pass. Copy is centred over the lower third of the object. Pinning is shorter.

**Mobile (375–430):** a separate composition.
- Portrait camera. The orrery is reframed into the upper 55% and cropped off-edge for scale.
- Copy and CTAs are bottom-anchored in the thumb zone, with full-width 52px buttons.
- No pointer tilt. A gentle gyroscope-free idle sway replaces it.
- Chapter transitions are short cross-fades and camera cuts, not long scrubs.
- Particles at about 25% or less, no post-processing except a cheap fake bloom sprite.
- Navigation collapses to the wordmark plus a menu sheet.
- `overflow-x: clip` on the root; tested at 375, 390 and 430.

**Reduced motion:** a static camera per chapter with fades only, and no autoplay rotation.

**No WebGL:** a pre-rendered AVIF still of each chapter's composition, clearly a still with no fake interactivity.

## 8. Technical architecture
- **Vite + React 18 + JavaScript (ESM)**, matching the repo's no-TypeScript rule. Static build, free hosting (Cloudflare Pages or Netlify).
- **three, @react-three/fiber, @react-three/drei, @react-three/postprocessing** for the scene.
- **gsap + ScrollTrigger + lenis** for scroll. GSAP also handles UI transitions, so we drop Framer Motion and avoid two motion libraries.
- **ESLint + Vitest + Playwright** for checks (Playwright covers the viewport screenshots and console-error checks).

```
frontend/
  src/
    app/          App.jsx, routes (landing only)
    styles/       tokens.css, fonts.css, base.css
    lib/          api.js (fetch + envelope), device.js (tier detection), motion.js
    scene/        Canvas.jsx (lazy), Orrery/, Nebula/, Starfield/, Asteroids/, ZodiacDial/, Portal/, CameraRig.jsx, quality.js
    chapters/     Hero/, Discover/, Guide/, Connect/, Begin/
    components/   Nav, Button, MeridianRule, ChapterIndex, Footer, Fallback
  public/         models/*.glb (Draco/meshopt), textures/*.ktx2, fallback/*.avif
```

- **One persistent Canvas.** A single `CameraRig` reads a scroll-progress store fed by ScrollTrigger and interpolates between chapter keyframes. Nothing is remounted, so there are no context losses.
- **Quality tiers** (`high` / `mid` / `low`) are chosen from viewport, `hardwareConcurrency`, GPU tier (drei `PerformanceMonitor`) and reduced-motion. Each tier sets particle counts, DPR cap (2 / 1.5 / 1.25), post-processing and geometry detail.
- **Mostly procedural geometry.** Rings, dial, constellation lines and particles are code (instancing and `Points` with custom shaders). A GLB is used only for the detailed orrery gear core.
- The **Canvas is lazy-loaded** after first paint. Hero text is real DOM rendered immediately, so it is the LCP element, never the canvas.
- Frame loop pauses when the tab is hidden or the hero is off-screen. Geometry, materials and textures are disposed on unmount.

## 9. Assets needed

| Asset | Source | Budget |
|---|---|---|
| Orrery core GLB (gears, arms) | Modelled in Blender by us, or a CC0 base heavily adapted | ≤ 400 KB Draco |
| Brushed-brass roughness/normal | CC0 (ambientCG / Poly Haven) to KTX2 | ≤ 300 KB |
| Small HDR environment for metal reflections | Poly Haven CC0, 1k | ≤ 250 KB |
| Planet textures ×3 | Procedural shader (no download) | 0 |
| Constellation data | Public-domain IAU line figures (shape only) | ≤ 20 KB |
| Fallback stills ×5 | Rendered from our own scene | ≤ 80 KB each AVIF |
| Fonts | Google Fonts OFL, self-hosted subsets | ≤ 120 KB total |
| Astrologer portrait | **Needs a backend field (§1)** | — |

Total JS + 3D budget for first load: under 450 KB gzipped before the scene, scene chunk under 900 KB.

## 10. Implementation phases
1. **Foundation & hero:** Vite app, tokens, fonts, nav, lazy Canvas, starfield, nebula, orrery, pointer tilt, hero copy and CTAs, tiers, WebGL fallback, reduced motion.
2. **Scroll storytelling:** Lenis, ScrollTrigger store, CameraRig, Chapter 02 dial and constellations.
3. **Astrologer experience:** `api.js`, Chapter 03 with live profile, slots and price, plus loading and error states.
4. **Consultation:** Chapter 04 portal and steps, booking CTA.
5. **Convergence:** Chapter 05 and footer.
6. **Polish:** responsive pass at all 7 widths, accessibility, Lighthouse (LCP under 2.5 s, CLS under 0.1), impeccable audit.

Each phase ends with lint, tests, build, and a browser check at 1440 and 390 with a console review, then stops for your approval.

## 11. Risks
- **Single astrologer versus the plural brief:** copy says "astrologer". Plural wording waits for a backend list.
- **Low-end Android GPUs:** mitigated by tiers, DPR caps and a mobile composition without post-processing.
- **Scroll-jacking feeling:** Lenis is tuned lightly, native scroll stays available, and every chapter can be reached through the nav.
- **Overall weight:** procedural geometry first, and the GLB is optional if the budget is exceeded.
- **CORS:** local dev needs `FRONTEND_ORIGIN=http://localhost:5173` in the backend's own `.env`. That is your setting; I won't change it.
