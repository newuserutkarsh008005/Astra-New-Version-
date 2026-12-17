# ASTRA — Creative Direction v2: "The Sanctum"

Status: PROPOSAL, awaiting approval. Supersedes the hero composition in PHASE-0-PLAN.md. No code has been written for it.

---

## 1. Critique of the current build

What exists (Phase 1): a large ASTRA wordmark on the left, a brass orrery on the right, a standard nav bar, two pill CTAs and particles on black.

Why it fails the brief:

1. **The 3D is an illustration, not a place.** The camera never moves, so the orrery is a product shot beside a headline. Nothing says "you are inside a universe".
2. **The layout is a SaaS template.** Headline left, visual right, two buttons, nav top-right. It's the most common hero on the web; the cosmos is just its skin.
3. **No sense of scale.** Everything is about the same size and distance. There's no foreground or background and nothing enormous, so there's no awe.
4. **No light story.** It's uniformly lit with no source, no beams and no atmosphere. Wonder comes from light revealing things; here everything is visible at once.
5. **The typography is laid over the scene, not part of it.** The wordmark has nothing to do with the world behind it.
6. **There's no journey.** The plan was five stacked sections over one static canvas, so scrolling would have meant reading, not travelling.
7. **The details read as a toy.** The gear, the cluttered asteroids, the dark planet beside the tagline and the ring crossing the nav button make it look like a model kit, not something ancient or divine.

What is worth keeping (engineering, not the look): the quality tiers and device detection (`lib/device.js`), design tokens and self-hosted fonts, lazy-loading the scene after first paint, the visibility-paused render loop, disposal patterns, the starfield shader (reworked), the WebGL-off fallback path, and the test and QC harness.

---

## 2. The concept: "The Sanctum"

> At the centre of an ancient galaxy floats **the Sanctum**: a celestial instrument the size of a world, made of colossal concentric rings of antique gold engraved with the zodiac. It has turned since before time, charting every life. ASTRA is the act of travelling to it.

One world, one continuous camera flight. The visitor doesn't scroll down a page; they **fly from the edge of the galaxy, through the Sanctum's rings, past its guiding star, through its portal, and back out to see it whole.**

Its visual pillars:

- **Monumental scale.** The rings are kilometres wide. We see them in pieces, through haze, the way you see a cathedral from inside it.
- **One light source tells the story.** A golden "heart-star" at the Sanctum's centre. Every chapter is a change in our relationship to that light.
- **Ancient precision.** Engraved glyphs, degree ticks and armillary geometry: an astronomer's instrument, not fantasy crystals.
- **Atmosphere.** Layered nebula volumes, dust in the light beams, depth fog. Distance must be felt.
- **Restraint in the interface.** Almost no chrome. Text appears like titles in a film.

Palette, by role:

| Role | Colour |
|---|---|
| Space | absolute black `#000` to obsidian `#0B0D14` |
| Depth and haze | midnight blue `#0E1A2E` to `#1C3A4A` |
| The light | heart-star champagne `#E8D3A2`, ember core `#F4C77A` |
| The Sanctum's metal | antique gold `#A8823F` with restrained bronze `#7A5230` shadows |
| Starlight and type | warm white `#F2F0EA` |

No purple, no neon, no glass cards.

Type: Cormorant Garamond (light, very wide tracking) for cinematic lines; Manrope for UI and body; JetBrains Mono for small "instrument readouts" (coordinates, chapter numbers).

---

## 3. Storyboard

Scroll runs from 0 to 100% over about 9 viewport-heights on desktop and about 11 on mobile. Each chapter is a stretch of one camera path through one scene.

### Chapter 01 — THE AWAKENING (0–18%)

| Beat | Picture | Camera | Type and interface |
|---|---|---|---|
| 1a. Load (no scroll) | Near-total black. Over about 2.5 s, stars fade in by depth, the far ones first. | Static, with a very slow drift forward. | One line, centred and small: *"Every story begins in the dark."* (This DOM line is the LCP element; it paints instantly.) |
| 1b | A pinpoint of gold light ignites far away and blooms softly. Faint light rays reach the camera through dust. | | The line fades. Mono hint at the bottom: `scroll to approach ↓` |
| 1c. Scroll 0–10% | Approach. Nebula layers part past the camera, giving parallax depth. A giant planet's dark limb crosses the lower foreground, lit on its rim by the distant star, to set the scale. | Dolly forward through the clouds. | |
| 1d. 10–18% | The **Sanctum** emerges from the haze: the silhouettes of concentric gold rings, tilted, slowly turning, the heart-star blazing between them. Light glints travel along the engravings. | Slows and settles. Desktop pointer gives ±2° parallax. | **"ASTRA"** appears as an engraving on the outermost ring: the letters catch the light as a glint sweeps along the band. Below, in DOM: *"Your universe. Your story."* and a single text link, `Begin the journey`. |

The wordmark is part of the object, not laid over it. An accessible DOM `<h1>` holds the same text.

### Chapter 02 — THE COSMIC MAP (18–45%)

| Beat | Picture | Camera |
|---|---|---|
| 2a. Transition | The camera passes **through the gap between two rings**: gold sweeps past at enormous scale and fills the frame for a moment. | Threads the rings. |
| 2b | Inside, the engraved zodiac glyphs lift off the rings as light and project outward into space. They become the **12 zodiac constellations**, drawn from real star positions (public catalogue data), star by star and line by line. | Slow 60° orbit around the heart-star. |
| 2c | The **ecliptic** appears as a thin luminous band encircling everything. Seven planets glide along it at different speeds. Degree ticks and house divisions draw in as faint geometry. | |
| 2d | Hovering a constellation (desktop) or tapping it (mobile) brightens it and shows its name and dates in mono. | Holds briefly. |

Type, in three timed lines (no cards): *"The stars have a story."*, then *"Twelve signs. Seven wanderers. One sky at the moment you arrived."*, then *"Discover yours."*

Honesty rule: no chart is calculated and nothing implies one. The map is illustrative. There's a link to sign up and add your birth details, which is a real backend feature.

### Chapter 03 — THE GUIDES (45–65%)

| Beat | Picture | Camera |
|---|---|---|
| 3a | One star among the constellations brightens and turns warmer: a **guiding star**. Its light draws a faint path. | Breaks orbit and follows the path. |
| 3b | Arrival at the **guide's observatory**: a slender gold armillary spire on a floating fragment of the Sanctum's ring, lit by its own lantern. Warmth and intimacy after the vastness. | Slow push-in, then settles three-quarter-on. |
| 3c | A DOM panel opens beside the spire: no card chrome, just type on darkness. It shows **real data** from `GET /api/v1/astrologer`: display name, bio and languages. | Hold. |

Type: *"Every journey needs a guide."*, followed by the API data, then the link `Meet your astrologer`.

Data facts and gaps:

- The backend has **one** astrologer. The world is built so each guide is a destination star, so it scales to many later, but today one star is shown. Inventing others is not allowed.
- There is no portrait, expertise field or ratings in the API. Those are documented gaps, and nothing is faked.
- Loading and error states: the spire still renders, and the text falls back to "Your guide is preparing. Check back soon." No fake content.

### Chapter 04 — THE CONNECTION (65–85%)

| Beat | Picture | Camera |
|---|---|---|
| 4a | The Sanctum's innermost ring **rises and turns upright**, becoming a monumental **portal**. The heart-star's light pours through it as a volumetric beam, with dust drifting in the light. | Pulls back to frame the gate, then aligns with it. |
| 4b | The camera moves towards and into the portal. Four **inner rings** stand in sequence inside like gates in a corridor of light. Each carries one step, engraved and then lit as we pass: **I Choose your guide · II Select a time · III Book securely · IV Meet face to face (video)** | Steady dolly through all four. |
| 4c | At the last gate the light turns warm white, like daylight from another room: a human connection. | |

Type: each step's DOM caption fades in as its ring passes. At the end there's one CTA, **Book a consultation**, linking to the booking flow. No pricing or availability claims unless they come from `/availability/*`.

### Chapter 05 — THE BEGINNING (85–100%)

| Beat | Picture | Camera |
|---|---|---|
| 5a | We come out the far side of the portal into open space. | Long pull-back and rise. |
| 5b | The whole Sanctum becomes visible for the **first time**, complete: rings, constellations, guiding star and portal, all converging. The constellations' lines collapse inward and the rings align flat. Together they form the **ASTRA sigil**: a ring-and-star mark made of light. | Final framing, centred and still. |
| 5c | Calm. Stars twinkle. The light breathes slowly. | Static. |

Type: *"Your universe is waiting."*, then the primary CTA **Begin your journey** (sign up) and the secondary **Book a consultation**. The footer rises from the bottom as plain, quiet DOM: links, legal and contact.

---

## 4. How the transitions connect

There are no cuts and no section backgrounds. Each transition is a physical move within one scene:

| From → to | Connecting device |
|---|---|
| 01 → 02 | Flying *through* the rings; the glyphs on the rings *become* the constellations. |
| 02 → 03 | One star in the map *becomes* the destination; its light path is the camera path. |
| 03 → 04 | The spire stands on a ring fragment; that ring family rises to become the portal. |
| 04 → 05 | Exiting the portal reveals the whole; everything seen converges into the sigil. |

The lighting arc runs: darkness, then a distant light, then inside the light, then a personal lantern, then a beam of light, then a calm whole. The colour temperature warms steadily from blue-black to champagne to warm white, then settles back to deep night with gold.

---

## 5. Desktop composition (1024 px and up)

- 16:9 framing, with the Sanctum mostly right of centre in chapters 1–3 so type has room on the left. The type is never a "column": short lines placed in the open space of each shot, like film titles.
- Interface chrome: a small sigil plus "ASTRA" top-left, a `Menu` text button top-right (it opens a full-screen chapter index), a thin chapter progress line on the right edge (01 to 05, clickable, scrolls to the chapter), and a `Book` text link. No nav bar of five links.
- Pointer: ±2–3° camera parallax plus a subtle glint on the engravings that follows the pointer. Hover on constellations in chapter 2.

## 6. Mobile composition (under 768 px)

This is not a scaled-down desktop. It is its own camera path, designed for a 9:19.5 frame.

| Chapter | Mobile framing |
|---|---|
| 01 | The Sanctum is seen **from below and nearly edge-on**, so the rings stack vertically and fill the tall frame. The heart-star sits in the upper third. Text is in the bottom third (the thumb zone). |
| 02 | Constellations are arranged around a **vertical** ecliptic arc. Tap to name one. Shown in four groups of three, not all twelve at once. |
| 03 | The spire is centred in the top half; the guide's text fills the lower half. |
| 04 | The portal is upright, which suits portrait naturally; the four gates stack straight ahead. |
| 05 | The sigil is centred; the CTAs are full-width and stacked, at least 52 px tall. |

Mobile budget: no post-processing except a cheap bloom at half resolution on high-tier phones; half the particles; nebula as 3 layered billboards instead of 6; the rings simplified (fewer segments, engravings done in the texture rather than the geometry); DPR capped at 1.5.

Native scroll is kept intact: no scroll-jacking, no pinning that traps the thumb. The chapter index is a full-screen menu with 56 px rows.

## 7. Reduced motion and no-WebGL

- **prefers-reduced-motion:** the camera does not scrub. Each chapter shows a still "keyframe" pose of the live scene, and the scene crossfades between chapter poses (opacity only) as each chapter's text enters. No twinkle, rotation or parallax.
- **No WebGL or a very low-end device:** pre-rendered stills of *our own* scene (captured from the build by a script, saved as AVIF/WebP at two sizes), one per chapter, crossfaded on scroll. Constellations in chapter 2 become an inline SVG so they stay interactive. This is labelled internally as the fallback; it never replaces the live scene where WebGL works.

---

## 8. Technical approach

### Architecture

- **One persistent, fixed `<Canvas>`** behind a normal DOM document of five chapter `<section>`s. Sections hold the text, links and semantics (headings, landmarks), so the page reads well with assistive technology and without the 3D.
- **One scene graph, a `World` component**, with chapter "acts" (Awakening, Map, Guide, Portal, Finale) that share objects (rings, stars, heart-star). Acts gate visibility and LOD so off-screen objects cost nothing.
- **Camera rig:** two `CatmullRomCurve3` splines (position and look-at), authored per layout (desktop and mobile), with eased keyframes at each chapter boundary. One normalised `progress` value (0 to 1) drives it.
- **Scroll:** Lenis for smooth native scroll, synced to GSAP's ticker. **GSAP ScrollTrigger** maps document scroll to `progress` and to per-chapter sub-timelines (text reveals, ring rise, constellation draw). Light `scrub` smoothing, never pinning that blocks scroll.
- **Pointer:** a damped parallax offset added on top of the rig, desktop and high or mid tier only.

### Rendering techniques

| Element | Technique |
|---|---|
| Sanctum rings | Procedural torus or extruded-profile geometry with bevels; `MeshPhysicalMaterial` (metalness, clearcoat, anisotropy) under a custom PMREM environment; glyphs and degree ticks from a generated texture atlas (canvas → texture, built once) used for emissive and roughness masks so the engravings catch the light. |
| "ASTRA" engraving | SDF text baked into the ring's emissive mask; a sweep uniform makes the glint travel. |
| Heart-star | Emissive core + fresnel corona shader + bloom. |
| Light rays and beams | Post-processing GodRays from the heart-star (desktop high tier); additive cone meshes with noise-scrolled, depth-faded shaders for the portal beam (all tiers). |
| Nebula | 4–6 large layered billboard volumes with fbm shader, soft depth fade, camera-relative parallax; blue-teal haze with gold scatter near the star. |
| Stars | Existing shader points, reworked: depth-layered, fade in by distance at load. |
| Constellations | Real J2000 star coordinates for the 12 zodiac figures (public domain, about 150 stars, a small JSON file); line segments with an animated draw shader; glyphs as SDF sprites. |
| Giant planet | One large sphere with an atmosphere-scatter rim shader, no texture download. |
| Dust | GPU particles in the beams only. |
| Post-processing | Bloom, GodRays (high tier), vignette, light film grain to avoid banding. Tiered off on low. |

### Assets

Fully procedural geometry and textures where possible, so there is no large download. The only fetched data is the constellation JSON (about 10 kB). Optionally, a single baked KTX2 cubemap of the distant galaxy backdrop, rendered once from our own nebula shader, to save GPU on mobile. Fallback stills are about 6 images at around 60 kB each, loaded only on the fallback path.

### Performance plan

- First paint is pure DOM: the opening line plus the minimal chrome. The 3D bundle loads after first paint and an idle callback; the opening "darkness" sequence hides the load naturally.
- Targets: LCP under 2.5 s, CLS under 0.1, 60 fps on desktop at the high tier and 30 fps or better on mid-range phones.
- Adaptive quality: the existing tier detection plus an FPS monitor that steps the tier down at runtime if frames drop.
- The render loop pauses when the tab is hidden; acts outside the current range are invisible; everything is disposed on unmount.
- Verification: Lighthouse runs plus Playwright at 375, 390, 430, 768, 1024, 1280 and 1440, with screenshots at each chapter's progress point.

### New dependencies (to be confirmed at implementation)

| Package | Why | Already covered? |
|---|---|---|
| `lenis` | Smooth native scroll synced with ScrollTrigger | No |
| `postprocessing` + `@react-three/postprocessing` | Bloom, GodRays, vignette, grain in one efficient merged pass | No; writing these by hand would duplicate a mature library |
| `@react-three/drei` (selective imports) | `PerformanceMonitor`, `useTexture`/KTX2 helpers, `Text` SDF if needed | No |

GSAP ScrollTrigger is already included in `gsap`.

---

## 9. Implementation phases (each one: QC, report, wait for approval)

| Phase | Scope |
|---|---|
| **A. World skeleton** | Fixed canvas, Lenis + ScrollTrigger, progress-driven camera rig on desktop and mobile splines, five DOM chapters with placeholder titles, chapter progress UI and menu. Blockout geometry. Proves the journey and the scroll feel. |
| **B. Chapter 01, final quality** | Darkness opening, star emergence, nebula, giant planet, the Sanctum rings with engraving, heart-star, rays, the ASTRA glint reveal. The quality bar is set here. |
| **C. Chapter 02** | Through-the-rings transition, glyph-to-constellation projection, ecliptic, planets, hover and tap. |
| **D. Chapter 03** | Guiding star path, spire, live astrologer API integration with loading, error and empty states. |
| **E. Chapter 04** | Ring-to-portal transformation, light beam, four step gates, booking CTA. |
| **F. Chapter 05 + footer** | Convergence into the sigil, final CTAs, footer. |
| **G. Resilience and polish** | Reduced-motion poses, fallback stills capture, adaptive quality, full-width QC matrix, Lighthouse, Impeccable critique. |

The current Phase 1 hero is replaced in Phase A. The reusable engineering listed in §1 is kept.

## 10. Open questions for approval

1. Concept: approve "The Sanctum" (a gold celestial instrument at a galaxy's heart) as the single world?
2. Wordmark as an engraving on the ring in chapter 1, rather than a large headline: OK?
3. Chapter 03 shows **one** guide (the backend reality), framed so it scales to many later: OK?
4. Add the three dependencies above?
