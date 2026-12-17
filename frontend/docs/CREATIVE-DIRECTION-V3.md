# ASTRA — Creative Direction V3: "The Divine, the Universe and Humanity"

Status: PROPOSAL, awaiting approval. Nothing below is implemented yet.
Supersedes the story and palette of V2 ("Sanctum"). It keeps V2's scroll engine and page structure.

---

## 1. What stays the same (the scrolling experience)

The engine already built in Phases A–B is kept as it is:

| Kept | Where it lives today |
|---|---|
| Lenis smooth scroll synced to the GSAP ticker, with no scroll hijacking | `src/lib/useSmoothScroll.js` |
| One ScrollTrigger that writes `scroll.progress`, and `chapterAt()` that derives the chapter | `src/app/App.jsx` |
| A damped CatmullRom keyframe camera with pointer parallax and one pose per chapter under reduced motion | `src/lib/rig.js` |
| The vertical chapter rail, the chapter menu dialog and the minimal top bar | `src/chrome/` |
| Large editorial type in DOM sections over a single fixed canvas | `src/chapters/` |
| A lazy-loaded World, the StaticCosmos fallback without WebGL, quality tiers, disposal on unmount | `src/world/` |

What changes:
- **The objects in the world.** The free-floating Planet and the V2 Portal are removed.
- **The camera keyframes.** One continuous path runs through the new story.
- **The palette.** It gets brighter.
- **The chapter copy.**

There is still one scene and one camera, and the five chapters remain points along a single path.

## 2. The narrative

**Divine → Universe → Stars → Humanity → Individual → Self-discovery**

The divine is shown as **light**, not as a figure or symbol: one source that everything comes from. This idea works across cultures. There are no deities, temples, mandalas, crosses, crescents, om, eyes or hands.

The story is told by **scale**:
- The camera starts at the edge of everything and ends in front of one person and one invitation.
- Each chapter is closer and more personal than the one before.
- Light passes the story along: the origin's light becomes starlight, starlight becomes the lines of constellations, those lines become one person's chart, the chart becomes the observatory's instrument, and everything finally gathers into the ASTRA mark.

> One thread of golden light is visible in every chapter. It is the "divine" made visual, and it is what connects the cosmos to the person.

## 3–4. The chapters: visual direction, objects and why they are there

### 01 · The Creation — "Before there was a story, there was the universe."

**At load**
- The screen is near-black midnight blue, not pure black.
- A single point of warm light breathes at the centre.
- In the first 1.5 s it opens: stars emerge outward in rings of depth, and dawn-coloured haze unfolds.

**Main objects**
- **The Origin:** a monumental luminous source made of a layered glow core, a slowly turning corona shader and long soft god-rays that reach across the frame. It stands for creation, the divine as light.
- **Forming nebulae:** volumetric-looking billboards in ivory, amber and deep blue that thicken as you scroll. They show the universe taking shape.
- **Distant galaxies:** two or three small spiral sprites deep in the field. They give the scene its immense scale.

**ASTRA identity:** the wordmark resolves from a glint of the Origin's light that sweeps across the letters.

**Removed:** the V2 engraved rings around the core. They read as "sun with orbital rings", which is what the brief rejects.

### 02 · The Celestial Order — "Every movement tells a story."

The camera pulls back and tilts until the light from Chapter 01 settles into a **system**.

**Objects**
- **An armillary sphere of light.** Thin, engraved, gold and bronze meridian rings slowly assemble around the scene. It is an astronomical instrument made at cosmic scale and stands for humanity's attempt to measure order.
- **Planets with purpose.** Seven classical bodies, small and refined rather than giant, ride illuminated orbital paths. Their speed ratios are honest, with inner bodies faster and outer slower. When two of them line up, a faint chord of light briefly links them, which shows relationships and cycles.
- **The ecliptic and the zodiac band.** A champagne-gold great circle is divided into twelve sectors, with small glyphs on it.
- **Constellations.** Stars in the twelve zodiac sectors draw their real stick figures one by one, line by line. This is zodiac geometry emerging through stars.

**Interaction:** hover, tap or keyboard focus on a planet or sign shows its name and one line of traditional meaning, for example "Saturn: structure, time, discipline." The text is descriptive, with no predictions and no chart calculation.

**Why planets here:** they belong to a coordinated system, and none of them sits next to a headline.

### 03 · The Human Connection — "Somewhere within this vast universe, there is your story."

This is the key turn. The camera descends from cosmic scale to the scale of one person.

**Objects**
- **The horizon and a human silhouette.** A low, gently lit horizon line in dawn amber, with a single small figure standing on it and looking up. It is a stylised, gender-neutral, faceless silhouette built as geometry or SVG in-house, with no stock asset.
- **A personal constellation.** Stars above the figure brighten and connect into a new pattern of the figure's own.
- **The birth-chart composition.** The armillary rings from Chapter 02 flatten and come down over the figure, turning into a chart wheel: twelve houses, zodiac glyphs on the rim, and planet markers dropping into place.

**Transformation:** the universal map becomes an individual's astrological identity, made from the same rings and the same planets.

**Honesty:** the chart is illustrative only. The copy says "a birth chart maps the sky at the moment you were born" and never shows a fake reading.

### 04 · The Guides — "Every journey deserves a guide."

The chart wheel rises and stands upright, becoming the **dome and aperture of a celestial observatory**: ribs of bronze, a slit of starlight, and an instrument at the centre.

**Objects**
- **The observatory.** Architecture made of light lines and solid bronze ribs, softly lit from within. It stands for the human pursuit of understanding.
- **Guide destinations.** Each real astrologer from the live API (`GET /astrologers`) is a small lit alcove or star within the observatory, with name, specialities, languages and rating if present. The HTML cards are anchored to these lights rather than floating over the background. Loading shows the alcoves dim, an error shows a calm message with retry, and if no one is listed it says "Guides are joining soon." No invented guides or reviews.

**Transition:** cosmic discovery turns into human guidance, with the instrument handing over to people.

### 05 · Your Journey — "Your universe. Your story."

The camera passes through the observatory aperture into open, luminous space.

**Objects**
- **Convergence.** Every thread so far draws into the centre and forms the ASTRA mark as a quiet monument of light: the Origin's glow, the orbital paths, the constellation lines and the chart rim.
- **Dawn.** The background warms to its brightest state, a soft dawn horizon. The page ends in light, where it began in darkness.

**Copy:** supporting text "Discover a more personal perspective on astrology through technology and human guidance."

**CTA:** "Begin Your Journey", linking to the booking or sign-up route. The footer follows.

## 5. How planets and constellations carry meaning

| Element | Means | Appears in |
|---|---|---|
| The Origin's light | Creation, the divine | 01, then as the golden thread through every chapter |
| Orbital paths | Order and cycles | 02 |
| Alignment chords | Relationships | 02 |
| Constellations | Patterns in the heavens | 02, and the personal one in 03 |
| Armillary rings | The human measuring the cosmos | 02, becoming the chart in 03 and the dome in 04 |
| Chart wheel | The cosmos mapped to a person | 03 |
| Observatory | The pursuit of understanding and guidance | 04 |
| ASTRA mark | Everything converging on your story | 05 |

The rule is that **nothing appears without a role, and nothing disappears without becoming the next thing.** The armillary rings are the backbone: one object that is transformed three times.

## 6. Brighter palette

| Token | Hex | Role |
|---|---|---|
| `--deep-cosmos` | `#0B1430` | Deepest background, used instead of black |
| `--midnight` | `#14234A` | Main sky |
| `--cosmic-blue` | `#22386B` | Haze and depth layers |
| `--dawn` | `#E9B98A` | Horizon glow (03, 05) |
| `--amber` | `#D99A4E` | Warm light, nebula cores |
| `--bronze` | `#9C6B3C` | Structure: ribs, engraving |
| `--metallic-gold` | `#C9A15A` | Important objects only |
| `--champagne` | `#E6CF9C` | Lines, ecliptic, highlights |
| `--ivory` | `#F5EDDC` | Body text, starlight |
| `--celestial-white` | `#FFF8EC` | Peak light, the Origin core |

- **Rules:**
  - Gold is reserved for revelations: the Origin, the ecliptic, the constellation lines being drawn, the chart, and the CTA.
  - No purple and no neon.
  - Overall brightness rises chapter by chapter, from deep cosmos to dawn.
- **Contrast:** text sits on `--deep-cosmos` or `--midnight` regions with ivory type, keeping ≥ 4.5:1. In the bright dawn of Chapter 05 the copy switches to `--deep-cosmos` ink.
- **Tone mapping:** ACES with exposure raised about 1.3×, plus a subtle blue to amber height-fog gradient, so depth reads through light rather than darkness.

## 7. Transitions

| From → to | What happens | Driver |
|---|---|---|
| Load → 01 | The point of light opens, stars emerge and the wordmark glints | Time-based intro of about 1.5 s, which does not block scroll |
| 01 → 02 | The camera pulls back; the Origin's rays bend into orbital paths and the armillary rings assemble | Scroll |
| 02 → 03 | The camera tilts down to the horizon; the rings flatten into the chart wheel above the figure; zodiac stars re-link into the personal constellation | Scroll |
| 03 → 04 | The chart wheel rises upright into the observatory dome and the camera enters; guide lights ignite | Scroll |
| 04 → 05 | Through the aperture, every thread converges into the ASTRA mark and the sky warms to dawn | Scroll |

- **Motion:** every morph is a scroll-scrubbed interpolation of the same geometry, so there are no cuts and no cross-fades between separate scenes. Text reveals use GSAP. Framer Motion is not added: GSAP already covers the UI motion, and adding it would be a new dependency for no gain. I'll add it if you still want it.
- **Reduced motion:** a single well-composed still pose per chapter, with no morph animation and the content fully readable.

## 8. Mobile

- **A separate portrait composition, not a scaled-down desktop:**
  - the camera sits further back and higher;
  - the objects are centred above the text;
  - the copy sits in the lower 45% of the screen.
- **Simplified per chapter:**
  - 02 has 5 visible planets and constellations drawn in sequence rather than all at once;
  - 03 is a vertical stack, with the figure at the bottom of the frame and the chart above it;
  - 04 shows guides as a vertical list anchored to a column of lights.
- **Input:** tap replaces hover, targets are ≥ 44 px, and there is no pointer parallax; a gentle gyro-free drift is used instead.
- **Performance:**
  - the low tier with no bloom;
  - fewer particles;
  - DPR capped at 1.5;
  - the World still lazy-loads after first paint;
  - the target stays LCP < 2.5 s and CLS < 0.1.
- **Checked at:** 375, 390, 430, 768, 1024, 1280 and 1440.

## 9. Implementation phases (after approval)

| Phase | Scope |
|---|---|
| V3-A | Palette, lighting and tone mapping; new camera path; remove Planet and Portal; new copy |
| V3-B | Chapter 01, The Creation: Origin, god-rays, nebula formation, intro and glint |
| V3-C | Chapter 02, The Celestial Order: armillary, orbits, alignments, constellations, hover and tap |
| V3-D | Chapter 03, The Human Connection: horizon, figure, rings becoming the chart, personal constellation |
| V3-E | Chapter 04, The Guides: observatory morph and live astrologer API with all states |
| V3-F | Chapter 05, Your Journey: convergence, dawn, CTA and footer |
| V3-G | Resilience: reduced-motion poses, fallback stills, adaptive quality, full QC matrix, Lighthouse, Impeccable critique |

Each phase gets the full QC: lint, tests, build, browser checks at the widths above, console and CLS. Each phase also waits for your approval before the next one starts.

**Open points**
- The project `CLAUDE.md` says the repo is backend-only, which conflicts with `frontend/`.
- The CTA target route depends on the booking frontend that doesn't exist yet. Until then it links to the guides section.
