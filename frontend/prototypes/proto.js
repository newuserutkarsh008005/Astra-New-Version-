// ASTRA design prototype: PLACEHOLDER DATA ONLY. No network calls. Not part of the app build.
import '@fontsource-variable/cormorant-garamond';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/inter';
import '@fontsource-variable/geist-mono';
import './proto.css';

const PH = '<span class="ph">Sample</span>';

// Placeholder data, shaped like the real API responses (see docs/ASTRA-PAGE-DESIGN-BLUEPRINT.md).
const D = {
  me: { displayName: 'Aarav' },
  astrologer: { displayName: 'Astrologer Name', languages: ['Hindi', 'English'], bio: [
    'Placeholder biography. The real text comes from GET /astrologer → bio and is shown here exactly as written, paragraph breaks preserved.',
    'This second paragraph shows how longer biographies wrap at a comfortable reading width. No credentials, photo or years of experience are shown because the API does not provide them.',
  ] },
  reviews: { summary: { count: 3, averageRating: 4.7 }, items: [
    { rating: 5, comment: 'Sample review text. Real reviews come from GET /reviews and carry no reviewer name.', createdAt: '12 Dec 2026' },
    { rating: 5, comment: 'Sample review text for layout: a slightly longer comment to show how two lines of reflection read inside the list.', createdAt: '02 Dec 2026' },
    { rating: 4, comment: 'Sample review text.', createdAt: '21 Nov 2026' },
  ] },
  config: { price: '₹2,100', duration: '60 min', tz: 'Asia/Kolkata' },
  charts: [
    { id: 'c1', label: 'My chart', fullName: 'Aarav Sharma', dob: '14 Mar 1994', time: '06:42', unknown: false, place: 'Lucknow, Uttar Pradesh, India', lat: '26.8467', lon: '80.9462', tz: 'Asia/Kolkata', updated: '16 Dec 2026' },
    { id: 'c2', label: "Mum's chart", fullName: 'Meera Sharma', dob: '02 Aug 1968', time: null, unknown: true, place: 'Varanasi, India', lat: null, lon: null, tz: null, updated: '09 Dec 2026' },
  ],
};

const I = {
  star: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.6 6.9L20 10l-6.4 1.1L12 18l-1.6-6.9L4 10l6.4-1.1z"/></svg>',
  home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  chart: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v18M3 12h18"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  side: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M9 5v14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  l: '<path d="M15 6l-6 6 6 6"/>', r: '<path d="M9 6l6 6-6 6"/>',
};
const ic = (k, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;

const NAV = [
  ['home', 'Home', 'home'], ['astrologer', 'Your Astrologer', 'user'], ['charts', 'Birth Charts', 'chart'],
  ['consultations', 'Consultations', 'cal'], ['notifications', 'Notifications', 'bell'], ['account', 'Account', 'gear'],
];
const PAGES = [['home', 'Home'], ['astrologer', 'Your Astrologer'], ['charts', 'Birth Charts'], ['chart/c1', 'Chart detail'], ['booking/1', 'Booking']];

const starsRow = (n, size = 16) => `<span class="stars-row" role="img" aria-label="${n} of 5">${[1,2,3,4,5].map((i) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" class="${i <= Math.round(n) ? '' : 'off'}" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>`).join('')}</span>`;

const starfield = () => {
  let s = ''; let x = 7;
  for (let i = 0; i < 70; i++) { x = (x * 9301 + 49297) % 233280; const a = x / 233280; x = (x * 9301 + 49297) % 233280; const b = x / 233280; s += `<circle cx="${(a * 400).toFixed(1)}" cy="${(b * 600).toFixed(1)}" r="${(0.3 + ((i * 37) % 10) / 14).toFixed(2)}" opacity="${(0.25 + ((i * 53) % 10) / 14).toFixed(2)}"/>`; }
  return `<svg class="stars" viewBox="0 0 400 600" preserveAspectRatio="xMidYMid slice" fill="#FCFAF5" aria-hidden="true">${s}</svg>`;
};

// Empty cartographic frame: rings + 12 neutral divisions. NO placements: chart calculation does not exist.
const carto = (size, coords) => {
  const c = size / 2, R = c - 6, r2 = R * 0.78, r3 = R * 0.42;
  let ticks = '';
  for (let i = 0; i < 72; i++) { const a = (i * 5 * Math.PI) / 180, l = i % 6 === 0 ? 10 : 4; ticks += `<line x1="${c + Math.cos(a) * R}" y1="${c + Math.sin(a) * R}" x2="${c + Math.cos(a) * (R - l)}" y2="${c + Math.sin(a) * (R - l)}"/>`; }
  let div = '';
  for (let i = 0; i < 12; i++) { const a = (i * 30 * Math.PI) / 180; div += `<line x1="${c + Math.cos(a) * r3}" y1="${c + Math.sin(a) * r3}" x2="${c + Math.cos(a) * r2}" y2="${c + Math.sin(a) * r2}"/>`; }
  const rim = coords ? `<text x="${c}" y="${c - r3 / 2 + 4}" text-anchor="middle" font-family="Geist Mono Variable, monospace" font-size="${size / 30}" fill="currentColor" opacity=".7" letter-spacing="1">${coords}</text>` : '';
  return `<svg viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><circle cx="${c}" cy="${c}" r="${R}" opacity=".7"/><circle cx="${c}" cy="${c}" r="${R - 12}" opacity=".35"/><circle cx="${c}" cy="${c}" r="${r2}" opacity=".5"/><circle cx="${c}" cy="${c}" r="${r3}" opacity=".5"/><g opacity=".35">${ticks}</g><g opacity=".22" stroke-dasharray="2 4">${div}</g>${rim}</svg>`;
};

function shell(active, body) {
  const nav = NAV.map(([k, label, icon]) => {
    const live = ['home', 'astrologer', 'charts'].includes(k);
    const href = live ? `#${k}` : `#${active}`; // not prototyped → stays put (marked)
    return `<li><a class="nav-a" href="${href}" ${k === active ? 'aria-current="page"' : ''} ${live ? '' : 'aria-disabled="true" title="Not part of this prototype"'}>${ic(icon)}<span>${label}</span></a></li>`;
  }).join('');
  const bn = [['home', 'Home', 'home'], ['astrologer', 'Astrologer', 'user'], ['charts', 'Charts', 'chart'], ['consultations', 'Sessions', 'cal']]
    .map(([k, l, icon]) => `<a href="#${['home','astrologer','charts'].includes(k) ? k : active}" ${k === active ? 'aria-current="page"' : ''}>${ic(icon, 22)}${l}</a>`).join('');
  return `
  <div class="mtop"><a class="brand" href="#home">${I.star}<span>ASTRA</span></a><span class="mono-disc" style="width:36px;height:36px;font-size:13px">AS</span></div>
  <div class="shell">
    <aside class="side" aria-label="Primary">
      <a class="brand" href="#home">${I.star}<span>ASTRA</span></a>
      <nav aria-label="App"><ul>${nav}</ul></nav>
      <div class="side-foot"><span class="mono-disc" style="width:34px;height:34px;font-size:12px">AS</span><span class="who">${D.me.displayName} ${PH}<small>Signed in</small></span><button class="collapse" aria-label="Collapse sidebar" data-act="collapse">${ic('side', 18)}</button></div>
    </aside>
    <main class="main" id="main"><div class="wrap">${body}</div></main>
  </div>
  <nav class="bnav" aria-label="App">${bn}<button data-act="more" aria-haspopup="dialog">${ic('more', 22)}More</button></nav>`;
}

/* ---------- HOME ---------- */
function home() {
  const c = D.charts[0];
  return shell('home', `
  <p class="crumb">Home</p>
  <div class="home">
    <div>
      <h1 class="display">Good evening, ${D.me.displayName}</h1>
      <p class="lede">Your next consultation is in three days. Everything you need before then is below. ${PH}</p>

      <section class="sec" style="margin-top:32px" aria-labelledby="h-next">
        <div class="sec-head"><h2 class="h2" id="h-next">Next consultation</h2><span class="badge b-ok">Confirmed</span></div>
        <div class="next">
          <div class="next-date"><div class="d">20</div><div class="m">Dec · Sun</div></div>
          <div class="next-body"><div class="t">16:00 – 17:00 <span class="meta">IST</span> ${PH}</div><p class="muted">With ${D.astrologer.displayName} · for “${c.label}”. Join opens 10 minutes before.</p></div>
          <a class="btn btn-secondary" href="#home">View details</a>
        </div>
      </section>

      <section class="sec" aria-labelledby="h-act">
        <div class="sec-head"><h2 class="h2" id="h-act">Recommended</h2><span class="meta">Derived from your account</span></div>
        <ol class="actions">
          <li><div><b>Add the birth time to “Mum's chart”</b><span class="s">The time is marked unknown. Add it if you find it.</span></div><a class="btn btn-quiet" href="#chart/c2">Open chart</a></li>
          <li><div><b>Prepare questions for Sunday</b><span class="s">You can reschedule until 24 hours before.</span></div><a class="btn btn-quiet" href="#home">See booking</a></li>
        </ol>
      </section>

      <section class="sec" aria-labelledby="h-rec">
        <div class="sec-head"><h2 class="h2" id="h-rec">Recent activity</h2><a class="btn btn-quiet" href="#home">All notifications</a></div>
        <ul class="activity">
          <li><span>Payment received for 20 Dec consultation ${PH}</span><span class="meta">2d ago</span></li>
          <li><span>Booking confirmed</span><span class="meta">2d ago</span></li>
          <li><span>“Mum's chart” added</span><span class="meta">8d ago</span></li>
        </ul>
      </section>
    </div>

    <div>
      <section class="identity on-ink" aria-labelledby="h-id">
        ${starfield()}
        <p class="meta-u">Celestial identity ${PH}</p>
        <h2 id="h-id">${c.label}</h2>
        ${carto(260, `${c.lat}°N  ${c.lon}°E`).replace('<svg', '<svg class="ring"')}
        <dl class="id-rows">
          <div><dt>Born</dt><dd>${c.dob}</dd></div>
          <div><dt>Time</dt><dd class="mono">${c.time} IST</dd></div>
          <div style="grid-column:1/-1"><dt>Place</dt><dd>${c.place}</dd></div>
        </dl>
        <p class="id-note">Stored birth details. Chart calculation isn't available yet, so no placements are shown. <a href="#chart/c1">Open chart</a></p>
      </section>

      <div class="aside-list">
        <h2 class="meta-u" style="margin-bottom:4px">Your astrologer</h2>
        <div class="astro-row"><span class="mono-disc">AN</span><div style="flex:1"><div class="h3">${D.astrologer.displayName} ${PH}</div><div class="meta">${D.astrologer.languages.join(' · ')}</div></div><a class="btn btn-quiet" href="#astrologer">Profile</a></div>
        <div class="shortcuts"><a class="btn btn-secondary" href="#booking/1">Book a session</a><a class="btn btn-secondary" href="#charts/new">New chart</a></div>
      </div>
    </div>
  </div>`);
}

/* ---------- ASTROLOGER ---------- */
function astrologer() {
  const a = D.astrologer, r = D.reviews;
  return shell('astrologer', `
  <p class="crumb">Your astrologer</p>
  <div class="astro">
    <div>
      <header class="astro-head">
        <span class="mono-disc lg" aria-hidden="true">AN</span>
        <div><h1 class="display">${a.displayName}</h1><div class="langs"><span class="meta-u">Speaks</span>${a.languages.map((l) => `<span class="meta">${l}</span>`).join('')} ${PH}</div></div>
      </header>
      <section class="sec bio" aria-labelledby="h-about"><h2 class="h2" id="h-about" style="margin-bottom:14px">About ${PH}</h2>${a.bio.map((p) => `<p>${p}</p>`).join('')}</section>
      <section class="sec" aria-labelledby="h-rev">
        <div class="sec-head"><h2 class="h2" id="h-rev">Reviews</h2></div>
        <div class="rating-sum"><span class="n">${r.summary.averageRating.toFixed(1)}</span>${starsRow(r.summary.averageRating, 18)}<span class="meta">${r.summary.count} reviews ${PH}</span></div>
        ${r.items.map((x) => `<article class="review">${starsRow(x.rating, 14)}<p>${x.comment}</p><span class="meta">${x.createdAt}</span></article>`).join('')}
      </section>
    </div>
    <aside class="book-aside" aria-labelledby="h-book">
      <p class="meta-u" id="h-book">One session</p>
      <div style="display:flex;align-items:baseline;gap:10px;margin-top:8px"><span class="price">${D.config.price}</span>${PH}</div>
      <dl class="kv"><dt>Length</dt><dd>${D.config.duration}</dd><dt>Next open</dt><dd>Sat 19 Dec · 14:00</dd><dt>Timezone</dt><dd class="meta" style="color:var(--text-strong)">IST</dd></dl>
      <a class="btn btn-primary btn-block" href="#booking/1">Book a session</a>
      <p class="meta" style="margin:14px 0 0;text-align:center">Full refund up to 24h before</p>
    </aside>
  </div>`);
}

/* ---------- CHARTS ---------- */
function charts(drawer) {
  const rows = D.charts.map((c) => `
    <tr class="row" data-href="#chart/${c.id}">
      <td><a class="lbl" href="#chart/${c.id}">${c.label}</a></td>
      <td class="c-name">${c.fullName}</td>
      <td class="c-dob">${c.dob}${c.unknown ? ' <span class="badge b-neutral">Time unknown</span>' : ` <span class="mono">${c.time}</span>`}</td>
      <td class="c-place">${c.place}</td>
      <td class="c-coord mono">${c.lat ? `${c.lat}, ${c.lon}` : '<span class="muted">No coordinates</span>'}</td>
      <td class="c-act"><button class="icon-btn" aria-label="Actions for ${c.label}" data-act="noop">${ic('more', 18)}</button></td>
    </tr>`).join('');
  return shell('charts', `
  <p class="crumb">Birth charts</p>
  <div class="page-head"><div><h1 class="display">Birth charts</h1><p class="lede">Birth details you've saved. Use any of them when booking. ${PH}</p></div><a class="btn btn-primary" href="#charts/new">New chart</a></div>
  <table class="ledger"><thead><tr><th>Label</th><th>Name</th><th>Born</th><th>Place</th><th>Coordinates</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${rows}</tbody></table>
  ${drawer ? chartDrawer() : ''}`);
}

function chartDrawer() {
  return `<div class="scrim" data-act="close-scrim"><div class="drawer" role="dialog" aria-modal="true" aria-labelledby="h-new">
    <header><h2 class="h2" id="h-new">New birth chart</h2><a class="icon-btn" href="#charts" aria-label="Close">${ic('x', 18)}</a></header>
    <form onsubmit="return false">
      <div class="field"><label for="f-l">Label</label><input id="f-l" maxlength="60" placeholder="e.g. My chart" /><div class="help">Only you see this. Up to 60 characters.</div></div>
      <div class="field"><label for="f-n">Full name</label><input id="f-n" maxlength="120" /></div>
      <div class="row2">
        <div class="field"><label for="f-d">Date of birth</label><input id="f-d" type="date" min="1900-01-01" /></div>
        <div class="field"><label for="f-t">Time of birth</label><input id="f-t" type="time" /></div>
      </div>
      <label class="check"><input type="checkbox" data-act="unknown" /> I don't know the birth time</label>
      <div class="field err"><label for="f-p">Place of birth</label><input id="f-p" maxlength="200" aria-invalid="true" aria-describedby="f-p-h" /><div class="help" id="f-p-h">Enter the place of birth. (example error state)</div></div>
      <details class="adv"><summary>Coordinates and timezone (optional)</summary>
        <div class="row2" style="margin-top:14px"><div class="field"><label for="f-la">Latitude</label><input id="f-la" inputmode="decimal" /></div><div class="field"><label for="f-lo">Longitude</label><input id="f-lo" inputmode="decimal" /></div></div>
        <div class="field" style="margin-top:14px"><label for="f-z">Timezone</label><select id="f-z"><option>Not set</option><option>Asia/Kolkata</option></select></div>
        <p class="help muted" style="font-size:13px">Place search isn't available yet, so coordinates are entered by hand.</p>
      </details>
    </form>
    <footer><a class="btn btn-secondary" href="#charts">Cancel</a><button class="btn btn-primary" data-act="noop">Save chart</button></footer>
  </div></div>`;
}

function chartDetail(id) {
  const c = D.charts.find((x) => x.id === id) || D.charts[0];
  const row = (k, v, mono) => `<div><dt>${k}</dt><dd${mono ? ' class="mono"' : ''}>${v ?? '<span class="muted" style="font-weight:400">Not provided</span>'}</dd></div>`;
  return shell('charts', `
  <p class="crumb"><a href="#charts">Birth charts</a> / ${c.label}</p>
  <div class="page-head"><div><h1 class="display">${c.label}</h1><p class="lede">${c.fullName} ${PH}</p></div></div>
  <div class="detail">
    <section aria-labelledby="h-stored">
      <div class="panel-tag"><span class="dot"></span><h2 class="meta-u" id="h-stored" style="color:var(--text-strong)">Stored details</h2></div>
      <dl class="data">
        ${row('Full name', c.fullName)}${row('Date of birth', c.dob)}
        ${row('Time of birth', c.unknown ? '<span class="badge b-neutral">Time unknown</span>' : `${c.time}`, !c.unknown)}
        ${row('Place', c.place)}${row('Latitude', c.lat, true)}${row('Longitude', c.lon, true)}${row('Timezone', c.tz, true)}
        ${row('Last updated', c.updated, true)}
      </dl>
      <div class="detail-actions"><a class="btn btn-primary" href="#booking/1">Use for booking</a><a class="btn btn-secondary" href="#charts/new">Edit</a><button class="btn btn-quiet" style="color:var(--danger)" data-act="noop">Delete</button></div>
    </section>
    <section aria-labelledby="h-calc">
      <div class="panel-tag"><span class="dot off"></span><h2 class="meta-u" id="h-calc">Calculated chart</h2></div>
      <div class="carto">
        ${carto(380, c.lat ? `${c.lat}°N  ${c.lon}°E` : 'COORDINATES NOT SET')}
        <div class="notice" role="note">${ic('info', 18)}<span><b>Not available yet.</b> ASTRA stores your birth details. Planetary placements aren't calculated, so this frame stays empty rather than guessing.</span></div>
      </div>
    </section>
  </div>`);
}

/* ---------- BOOKING ---------- */
const B = { chart: 'c1', day: 19, slot: '14:00' };
function booking(step) {
  step = Math.min(Math.max(+step || 1, 1), 4);
  const labels = ['Chart', 'Date', 'Time', 'Review'];
  const steps = labels.map((l, i) => `<li class="${i + 1 < step ? 'done' : i + 1 === step ? 'cur' : ''}" ${i + 1 === step ? 'aria-current="step"' : ''}><span class="n">${i + 1 < step ? '✓' : i + 1}</span>${l}</li>`).join('');
  const c = D.charts.find((x) => x.id === B.chart);
  const pane = [null, stepChart, stepDate, stepTime, stepReview][step]();
  const sum = (k, v, on) => `<div><dt>${k}</dt><dd class="${on ? '' : 'pending'}">${on ? v : 'Not chosen'}</dd></div>`;
  return shell('', `
  <p class="crumb"><a href="#astrologer">Your astrologer</a> / Book a session</p>
  <h1 class="display" style="margin-bottom:28px">Book a session</h1>
  <ol class="steps" aria-label="Booking progress">${steps}</ol>
  <div class="steps-sm"><span class="meta-u">Step ${step} of 4 · ${labels[step - 1]}</span><div class="bar"><i style="width:${step * 25}%"></i></div></div>
  <div class="book">
    <div class="step-pane" key="${step}">${pane}</div>
    <aside class="summary on-ink" aria-labelledby="h-sum">
      <p class="meta-u">Summary ${PH}</p>
      <h2 id="h-sum">${D.astrologer.displayName}</h2>
      <dl>
        ${sum('Chart', c.label, step >= 1)}
        ${sum('Date', `Sat ${B.day} Dec 2026`, step >= 3)}
        ${sum('Time', `${B.slot} – 15:00 IST`, step >= 4)}
        ${sum('Length', D.config.duration, true)}
      </dl>
      <div class="total"><span class="meta-u">Total</span><span class="price">${D.config.price}</span></div>
      <p class="policy">Cancel 24h+ before: full refund. 2–24h: 50%. Under 2h: no refund. Payment is taken by our payment provider on the next step.</p>
    </aside>
  </div>`);
}
const nav2 = (step, nextLabel = 'Continue', disabled = false) => `<div class="step-nav">${step > 1 ? `<a class="btn btn-secondary" href="#booking/${step - 1}">${ic('l', 16)} Back</a>` : '<a class="btn btn-secondary" href="#astrologer">Cancel</a>'}<a class="btn btn-primary" href="#booking/${step + 1}" ${disabled ? 'aria-disabled="true"' : ''}>${nextLabel} ${ic('r', 16)}</a></div>`;
function stepChart() {
  return `<h2 class="h2">Whose chart is this session for?</h2><p class="muted" style="margin:0">The astrologer receives a copy of these birth details with your booking.</p>
  <div role="radiogroup" aria-label="Birth chart" style="margin-top:18px">${D.charts.map((c) => `<label class="chart-opt"><input type="radio" name="chart" value="${c.id}" ${c.id === B.chart ? 'checked' : ''} data-act="chart"/><span><span class="h3" style="display:block">${c.label}</span><span class="meta">${c.fullName} · ${c.dob} · ${c.unknown ? 'time unknown' : c.time}</span></span></label>`).join('')}</div>
  <a class="btn btn-quiet" href="#charts/new" style="margin-top:14px">+ Add a new chart</a>${nav2(1)}`;
}
function stepDate() {
  // Window: 2–30 days ahead (from config). Placeholder: today = 17 Dec 2026 (Thu). Dec 1 2026 = Tuesday.
  const avail = { 19: 3, 20: 1, 21: 2, 23: 3, 24: 2, 26: 3, 27: 3, 28: 1, 30: 2, 31: 3 };
  let cells = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<span class="wd">${d}</span>`).join('') + '<span></span>';
  for (let d = 1; d <= 31; d++) {
    const n = avail[d];
    cells += `<button class="day ${d === 17 ? 'today' : ''}" ${n ? '' : 'disabled'} aria-pressed="${d === B.day}" data-act="day" data-d="${d}" aria-label="${d} December${n ? `, ${n} open` : ', unavailable'}">${d}${n ? `<span class="cnt">${n} open</span>` : ''}</button>`;
  }
  return `<h2 class="h2">Choose a day</h2><p class="muted" style="margin:0">Open from 2 to 30 days ahead. Times are in IST. ${PH}</p>
  <div class="month"><div class="month-head"><button class="icon-btn" aria-label="Previous month" disabled>${ic('l', 18)}</button><span class="h3">December 2026</span><button class="icon-btn" aria-label="Next month" data-act="noop">${ic('r', 18)}</button></div><div class="grid7">${cells}</div></div>${nav2(2)}`;
}
function stepTime() {
  const s = [['14:00', '15:00', true], ['16:00', '17:00', false], ['18:00', '19:00', true]];
  return `<h2 class="h2">Choose a time</h2><p class="muted" style="margin:0">Saturday 19 December · IST ${PH}</p>
  <div class="slots" role="radiogroup" aria-label="Time">${s.map(([a, b, ok]) => `<button class="slot" role="radio" aria-checked="${a === B.slot}" ${ok ? '' : 'disabled'} data-act="slot" data-s="${a}"><span class="tm">${a} – ${b}</span><span class="meta">${ok ? '60 min' : 'Taken'}</span></button>`).join('')}</div>${nav2(3)}`;
}
function stepReview() {
  const held = location.hash.endsWith('held');
  return `<h2 class="h2">Review and hold your time</h2><p class="muted" style="margin:0">We hold the slot for 10 minutes while you pay.</p>
  <div class="consent"><label class="check"><input type="checkbox" checked /> <span>I agree to the session terms and consent to the consultation being recorded for my history. <span class="badge b-warn" style="margin-left:4px">Draft text · consent-v1 · not approved</span></span></label></div>
  ${held ? `<div class="hold" role="status"><span><b>Slot held.</b> Complete payment before the timer ends.</span><span class="clock" aria-label="9 minutes 42 seconds left">09:42</span></div>` : ''}
  <div class="step-nav"><a class="btn btn-secondary" href="#booking/3">${ic('l', 16)} Back</a>${held ? `<button class="btn btn-primary" data-act="noop" title="Payment is not part of this prototype">Continue to payment ${ic('r', 16)}</button>` : `<a class="btn btn-primary" href="#booking/4/held">Hold this time</a>`}</div>`;
}

/* ---------- router ---------- */
const root = document.getElementById('proto');
function render() {
  const h = location.hash.slice(1) || 'home';
  const [p, a] = h.split('/');
  const view = p === 'astrologer' ? astrologer() : p === 'charts' ? charts(a === 'new') : p === 'chart' ? chartDetail(a) : p === 'booking' ? booking(a) : home();
  const cur = p === 'chart' ? 'chart/c1' : p === 'booking' ? 'booking/1' : p;
  root.innerHTML = `<div class="proto-bar" role="note"><strong>DESIGN PROTOTYPE · PLACEHOLDER DATA · NOT CONNECTED TO THE API</strong><nav aria-label="Prototype pages">${PAGES.map(([k, l]) => `<a href="#${k}" ${k === cur ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav></div>${view}`;
  window.scrollTo(0, 0);
}
root.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act], tr.row');
  if (!t) return;
  const act = t.dataset.act;
  if (t.matches('tr.row') && !e.target.closest('a,button')) { location.hash = t.dataset.href; return; }
  if (act === 'day') { B.day = +t.dataset.d; render(); }
  else if (act === 'slot') { B.slot = t.dataset.s; render(); }
  else if (act === 'chart') { B.chart = t.value; }
  else if (act === 'unknown') { document.getElementById('f-t').disabled = t.checked; }
  else if (act === 'collapse') { document.documentElement.style.setProperty('--side', getComputedStyle(document.documentElement).getPropertyValue('--side').trim() === '72px' ? '232px' : '72px'); }
  else if (act === 'close-scrim' && e.target === t) { location.hash = '#charts'; }
  else if (act === 'more') {
    const s = document.createElement('div');
    s.innerHTML = `<div class="scrim sheet-scrim" data-act="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true" aria-label="More"><div class="grab"></div><a href="#home">${ic('bell')}Notifications</a><a href="#home">${ic('gear')}Account</a><a href="#home">${ic('x')}Sign out</a></div>`;
    root.append(s); s.querySelector('.sheet a').focus();
    s.addEventListener('click', (ev) => { if (ev.target.dataset.act === 'close-sheet' || ev.target.closest('a')) s.remove(); });
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && location.hash === '#charts/new') location.hash = '#charts'; });
window.addEventListener('hashchange', render);
render();
