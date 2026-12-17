// Email rendering for notification deliveries (ADR 0013). Pure: no I/O.
// Produces { subject, text, html }. Booking details only (time, service, reference, price);
// never birth details, chart data or summary text. All interpolated values are HTML-escaped.

const COPY = Object.freeze({
  'booking.confirmed': {
    subject: 'Your consultation is confirmed',
    heading: 'Your consultation is confirmed',
    intro: 'Thank you, your payment was received and your session is booked. The details are below.',
    timeLabel: 'When',
    cta: 'View booking',
  },
  'booking.cancelled': {
    subject: 'Your consultation was cancelled',
    heading: 'Your consultation was cancelled',
    intro: 'This booking has been cancelled. If a refund applies, it will be processed to your original payment method.',
    timeLabel: 'Was scheduled for',
    cta: 'View booking',
  },
  'booking.rescheduled': {
    subject: 'Your consultation has a new time',
    heading: 'Your consultation has a new time',
    intro: 'Your session has been moved. Please note the updated time below.',
    timeLabel: 'New time',
    cta: 'View booking',
  },
  'booking.reschedule_proposed': {
    subject: 'A new time was proposed for your consultation',
    heading: 'A new time was proposed',
    intro: 'The astrologer has proposed a different time for your session. Please accept or decline it in the app.',
    timeLabel: 'Proposed time',
    cta: 'Review proposal',
  },
});

export const EMAIL_TEMPLATE_KEYS = Object.freeze(Object.keys(COPY));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function formatWhen(start, end, timeZone) {
  const tz = timeZone || 'Asia/Kolkata';
  const date = new Intl.DateTimeFormat('en-IN', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(start);
  const time = (d) => new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(d).toUpperCase();
  const zone = new Intl.DateTimeFormat('en-IN', { timeZone: tz, timeZoneName: 'short' }).formatToParts(start).find((p) => p.type === 'timeZoneName')?.value ?? tz;
  return `${date}, ${time(start)} – ${time(end)} (${zone})`;
}

const formatPrice = (paise, currency = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);

/**
 * @param {string} templateKey
 * @param {{ name?: string|null, timezone?: string|null }} recipient
 * @param {{ id: string, startsAt: Date, endsAt: Date, proposedStartsAt?: Date|null, proposedEndsAt?: Date|null,
 *           serviceName?: string|null, serviceDurationMinutes?: number|null, pricePaise?: number|null, currency?: string|null } | null} booking
 * @param {{ appUrl?: string|null }} [options]
 */
export function renderEmail(templateKey, recipient, booking, { appUrl = null } = {}) {
  const c = COPY[templateKey];
  if (!c) throw new Error(`Unknown email template: ${templateKey}`);
  const firstName = recipient?.name?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${firstName},` : 'Hello,';

  const rows = [];
  if (booking) {
    const proposal = templateKey === 'booking.reschedule_proposed' && booking.proposedStartsAt && booking.proposedEndsAt;
    const start = proposal ? booking.proposedStartsAt : booking.startsAt;
    const end = proposal ? booking.proposedEndsAt : booking.endsAt;
    rows.push([c.timeLabel, formatWhen(start, end, recipient?.timezone)]);
    if (proposal) rows.push(['Current time', formatWhen(booking.startsAt, booking.endsAt, recipient?.timezone)]);
    const minutes = booking.serviceDurationMinutes ?? Math.round((end - start) / 60000);
    rows.push(['Session', booking.serviceName ? `${booking.serviceName} · ${minutes} min` : `${minutes} min consultation`]);
    if (templateKey === 'booking.confirmed' && booking.pricePaise > 0) rows.push(['Amount paid', formatPrice(booking.pricePaise, booking.currency ?? 'INR')]);
    rows.push(['Booking reference', booking.id.slice(0, 8).toUpperCase()]);
  }
  const link = appUrl && booking ? `${appUrl.replace(/\/+$/, '')}/sessions/${booking.id}` : appUrl;

  const text = [
    greeting, '', c.intro, '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(rows.length ? [''] : []),
    link ? `${c.cta}: ${link}` : 'Open the ASTRA app for details.',
    '', '— ASTRA',
    'You are receiving this because you have a booking with ASTRA.',
  ].join('\n');

  const rowHtml = rows.map(([k, v]) => `
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #ece8f5;color:#6b6480;font-size:13px;width:38%;vertical-align:top">${esc(k)}</td>
            <td style="padding:10px 0;border-bottom:1px solid #ece8f5;color:#1d1830;font-size:14px;font-weight:600">${esc(v)}</td>
          </tr>`).join('');
  const button = link
    ? `<tr><td style="padding:28px 0 4px"><a href="${esc(link)}" style="display:inline-block;background:#4b2e83;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 24px;border-radius:8px">${esc(c.cta)}</a></td></tr>`
    : `<tr><td style="padding:24px 0 4px;color:#4a4460;font-size:14px">Open the ASTRA app for details.</td></tr>`;

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f2f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
  <span style="display:none;max-height:0;overflow:hidden">${esc(c.intro)}</span>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2f9;padding:32px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
        <tr><td style="padding:0 4px 16px;font-size:13px;letter-spacing:4px;font-weight:700;color:#4b2e83">ASTRA</td></tr>
        <tr><td style="background:#ffffff;border-radius:12px;padding:32px 28px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr><td style="font-size:22px;line-height:1.3;font-weight:700;color:#1d1830;padding-bottom:16px">${esc(c.heading)}</td></tr>
            <tr><td style="font-size:15px;color:#1d1830;padding-bottom:8px">${esc(greeting)}</td></tr>
            <tr><td style="font-size:15px;line-height:1.55;color:#4a4460;padding-bottom:${rows.length ? 20 : 0}px">${esc(c.intro)}</td></tr>
            ${rows.length ? `<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #ece8f5">${rowHtml}
            </table></td></tr>` : ''}
            ${button}
          </table>
        </td></tr>
        <tr><td style="padding:16px 4px 0;font-size:12px;line-height:1.5;color:#8a849c">You are receiving this because you have a booking with ASTRA. This is an automated message; replies are not monitored.</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  return { subject: c.subject, text, html };
}
