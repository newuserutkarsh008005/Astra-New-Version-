# ASTRA Design System — Luminous Celestial

Status: **DRAFT for review** (2026-12-17). Applies to the signed-in customer app only. The landing page keeps its own frozen cinematic system.

Concept: *a private observatory in daylight.* Ivory paper, ink-blue instruments, a thin line of champagne gold where something matters. Calm, exact, unhurried. Not SaaS, not mystic template.

---

## 1. Colour

### 1.1 Palette (raw)

| Token | Hex | Role |
|---|---|---|
| `--ivory` | `#F5F1E8` | Canvas (≈55%) |
| `--paper` | `#FCFAF5` | Raised surfaces, inputs, sidebar (≈20%) |
| `--midnight` | `#172B3A` | Primary ink, primary buttons, identity panel (≈15% with cosmic) |
| `--cosmic` | `#263F50` | Hover on midnight, secondary ink on dark |
| `--gold` | `#B18A50` | Accent: active marker, focus ring, key numerals (≤10%) |
| `--gold-soft` | `#D9C39A` | Gold on dark surfaces, hairline ornaments |
| `--charcoal` | `#292B2D` | Body text |
| `--stone` | `#858078` | Decorative / disabled only (fails AA for text on ivory) |

### 1.2 Semantic tokens (use these in components, never raw hex)

| Semantic | Value | Contrast notes |
|---|---|---|
| `--bg` | ivory | — |
| `--surface` | paper | — |
| `--surface-sunk` | `#EEE8DC` | wells, skeletons, table stripes |
| `--surface-ink` | midnight | identity panel, primary button |
| `--text` | charcoal | 13.0:1 on ivory |
| `--text-strong` | midnight | 13.4:1 on ivory |
| `--text-muted` | `#5F5A52` | 6.2:1 on ivory (stone darkened; stone itself is 3.4:1 → not for text) |
| `--text-on-ink` | paper | 13.9:1 on midnight |
| `--text-on-ink-muted` | `#B9C3CB` | 7.6:1 on midnight |
| `--accent` | gold | 2.9:1 on ivory → **never body text**; OK for ≥24px numerals, icons, 2px+ rules |
| `--accent-text` | `#7A5C2E` | 5.6:1 on ivory — gold when it must be readable text/link |
| `--accent-on-ink` | gold-soft | 8.4:1 on midnight |
| `--line` | `#E2DBCC` | default hairline (warm, not gold) |
| `--line-strong` | `#CFC6B4` | inputs at rest |
| `--focus` | gold, 2px + 2px offset | visible on ivory and paper |
| `--success` | `#2F6B4F` / bg `#E4EFE8` | |
| `--warning` | `#8A5A12` / bg `#F6EBD6` | |
| `--danger` | `#9B2C2C` / bg `#F6E3E0` | |
| `--info` | `#2E5470` / bg `#E3EBF1` | |

Rules
- Gold is **not** a default border. Borders are `--line`. Gold appears on: active nav marker, focus ring, the one key figure per screen, selected state ring, small ornaments.
- One dark (midnight) block per screen at most: the identity panel on Home, or the summary panel in Booking.
- No purple, no neon, no gradients except the single radial "sky" wash inside the midnight panel.
- Status colour is always paired with text (never colour alone).

## 2. Typography

| Role | Family | Size / line | Weight | Use |
|---|---|---|---|---|
| Display | Cormorant Garamond | 44/48 desktop, 34/38 mobile | 500 | One per page: page greeting / astrologer name |
| Title | Cormorant Garamond | 28/32 | 500 | Section display (sparingly) |
| Heading | Space Grotesk | 20/28 | 500 | Section headings |
| Subheading | Space Grotesk | 15/22 | 500 | Panel headings, nav |
| Body | Inter | 15/24 | 400 | Paragraphs, forms |
| Small | Inter | 13/20 | 400 | Helper text |
| Meta | Geist Mono | 12/16, tracking 0.04em, uppercase optional | 400 | Timestamps, coordinates, IDs, labels |
| Numeral | Space Grotesk tabular | 32/36 | 400 | Price, countdown, ratings |

- Max line length 68ch.
- Mono is for data (coordinates, times, IDs), never for paragraphs.
- Cormorant is never used below 24px or in UI controls.

## 3. Spacing, grid, breakpoints

- 4px base. Scale: 4, 8, 12, 16, 24, 32, 48, 64, 96.
- Sections separate by **space and a hairline**, not boxes.
- Desktop: sidebar 232px (collapsed 72px) + content max 1120px, 12-column grid, 24px gutter.
- Breakpoints: `sm 0–599` (1 col, bottom nav), `md 600–1023` (rail 72px, 6 col), `lg 1024–1279` (sidebar 232px), `xl ≥1280` (sidebar + wider content, max 1120).
- Touch targets ≥44px. Page padding 20px (sm), 32px (md), 48px (lg+).

## 4. Borders, radius, shadows

- Border: 1px `--line`. Inputs 1px `--line-strong`.
- Radius: `--r-sm 4px` (badges, inputs), `--r-md 8px` (buttons, panels), `--r-lg 14px` (dialog, identity panel). Nothing pill-shaped except status badges and avatar.
- Shadows: two only. `--shadow-1: 0 1px 2px rgba(23,43,58,.06)` (raised surface), `--shadow-2: 0 12px 32px rgba(23,43,58,.14)` (dialogs, drawers, toasts). No shadow on cards in flow.
- No nested cards. A panel may contain rows separated by hairlines, never another bordered box.

## 5. Icons

- One line set, 1.5px stroke, 20px grid (Lucide-style geometry, inlined SVG; no new dependency until approved).
- Icons only where they aid scanning: nav, status, input affordances. No decorative planets in UI chrome.
- Celestial ornament allowed in exactly two places: the identity panel sky and the chart "cartography" wheel outline (an empty frame, not invented placements).

## 6. Motion

- Durations: 120ms (hover/press), 200ms (expand, tab), 320ms (drawer, dialog). Easing `cubic-bezier(.2,.7,.2,1)`.
- Motion explains change (step slide in booking, drawer entry). No ambient looping animation in the app except a 60s ultra-slow star drift in the identity panel, disabled under reduced motion.
- `prefers-reduced-motion: reduce`: all transitions → opacity-only ≤120ms, drift off.

## 7. Components and states

Every interactive component has: rest, hover, focus-visible, active/pressed, disabled, loading (where async), error (where input).

| Component | Spec |
|---|---|
| **Button primary** | midnight bg, paper text, 44px, r-md. Hover cosmic. Focus gold ring. Disabled: `--surface-sunk` bg, `--text-muted`. Loading: label kept, inline spinner, `aria-busy`. |
| **Button secondary** | paper bg, 1px `--control-border`, midnight text. Hover bg ivory. |
| **Button quiet** | text only, accent-text, underline on hover. |
| **Button danger** | danger text on paper; filled danger only inside confirm dialog. |
| **Input / textarea** | paper bg, `--control-border`, r-sm, 44px. Label above (Space Grotesk 13), helper below (Inter 13 muted). Focus: border midnight + gold ring. Error: border danger, message below with icon, `aria-invalid` + `aria-describedby`. |
| **Select** | native `<select>` styled like input + chevron. |
| **Date picker** | Native `<input type="date">` for birth date (range 1900–today). For booking: custom month grid of *only bookable days* (window 2–30 days); unavailable days shown muted with strike-free low contrast + `aria-disabled`; selected day = midnight fill; today marker = gold dot. Keyboard: arrows move, Enter selects. |
| **Time slots** | Radio group rendered as rows (time range in mono + duration). Selected = midnight left bar + gold ring. Unavailable = disabled with label "Taken". |
| **Sidebar nav** | Paper bg, right hairline. Item 40px, icon + Space Grotesk 14. Active: 2px gold bar left, midnight text, ivory bg. Hover: ivory bg. Collapse toggle at bottom; collapsed shows icon + tooltip. |
| **Bottom nav (sm)** | 4 items: Home, Astrologer, Charts, Consultations + "More" opening a sheet with Notifications, Account, Sign out. 64px + safe-area. Active: midnight icon + label, gold dot above. |
| **Dialog** | paper, r-lg, shadow-2, max 480px, scrim `rgba(23,43,58,.4)`. Focus trap, Esc closes, returns focus. |
| **Drawer / sheet** | right on lg (420px), bottom sheet on sm. Same focus rules. |
| **Toast** | bottom-right (lg) / top (sm), midnight bg, paper text, 4s, pause on hover, `role=status`; errors `role=alert` and persist until dismissed. |
| **Tabs** | underline style, Space Grotesk 14, active midnight + 2px gold underline. Roving tabindex. |
| **Badge** | pill, 12px mono uppercase, semantic bg/fg pair. |
| **Progress (steps)** | horizontal numbered steps; done = midnight check, current = gold ring + label bold, upcoming = muted. On sm: "Step 2 of 4 · Date" + thin bar. |
| **Data panel** | label/value rows (meta label in mono, value in Inter), hairline between rows. "Stored" vs "Calculated" sections labelled explicitly. |
| **Review item** | stars (gold, aria-label "4 of 5"), comment, date mono. No names (API gives none). |
| **Empty state** | small line illustration (optional), Space Grotesk heading, one sentence, one primary action. |
| **Skeleton** | `--surface-sunk` blocks matching final layout, 1.2s shimmer (off with reduced motion). |
| **Error state** | inline: danger icon + message + Retry. Shows `requestId` in mono for support. Never raw stack. |
| **Confirm dialog** | title states the consequence ("Delete 'Mum's chart'?"), body explains reversibility, buttons: secondary Cancel (default focus), danger Confirm. |

## 8. Accessibility

- WCAG 2.2 AA. Text contrast ≥4.5:1 (large ≥3:1); UI component boundaries ≥3:1. `--line`/`--line-strong` are decorative separators only; **form controls use `--control-border: #8F8676`** (≈3.3:1 on paper) so inputs, selects and secondary buttons meet non-text contrast.
- Visible focus everywhere (gold 2px ring + offset). Never `outline: none` without replacement.
- Landmarks: `nav` (sidebar), `main`, one `h1` per page.
- Live regions for toasts, hold countdown announces at 5 min and 1 min only.
- Forms: labels always visible, errors summarised at top on submit with links to fields.
- Respect reduced motion and 200% zoom (no horizontal scroll at 320px CSS width).
