# ADR 0014 — Sidereal chart calculation with astronomy-engine

Status: Accepted (2026-12-17)

## Context
Customers and astrologers need computed birth charts: planet positions, ascendant, houses and nakshatras. Swiss Ephemeris is the standard library for this, but it is AGPL or requires a paid licence, and that does not fit a closed backend on the free tier.

## Decision
- Use `astronomy-engine` (MIT, pure JavaScript, no native build). Version pinned at 2.1.19.
- Zodiac: sidereal. Ayanamsa: Lahiri (linear model: 23.85282° at J2000 plus 50.2788″ per year). Nodes: mean node, Meeus formula; Ketu is Rahu + 180°. Houses: whole-sign. Ascendant uses mean obliquity.
- Local birth time is converted to UTC with IANA historical rules (Intl), so wartime offsets and DST are handled.
- Charts are computed on request (`customers/astro.js`) and not stored. No migration. Every result carries `calcVersion` (`astro-1`). Bump it whenever the method changes.
- Unknown birth time: positions are computed at local noon, and no ascendant or houses are returned.
- Missing coordinates or timezone return 409 `CHART_INCOMPLETE`.

## Consequences
- Accuracy is about arc-minute level for the planets, which is enough for sign, nakshatra and pada. The linear ayanamsa can differ by under 1′ from published Lahiri tables. A precise ayanamsa model can be adopted later behind a new `calcVersion`.
- Other house systems (Placidus and others) and divisional charts are not implemented.
- If precomputed charts are needed later, add a persisted cache keyed by `calcVersion`.
