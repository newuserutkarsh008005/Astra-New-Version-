import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderEmail, EMAIL_TEMPLATE_KEYS } from '../../../src/modules/notifications/email-template.js';
import { TEMPLATES } from '../../../src/modules/notifications/service.js';

const booking = {
  id: 'abcd1234-0000-4000-8000-000000000000',
  startsAt: new Date('2026-12-20T05:00:00Z'), endsAt: new Date('2026-12-20T05:30:00Z'),
  proposedStartsAt: new Date('2026-12-21T06:00:00Z'), proposedEndsAt: new Date('2026-12-21T06:30:00Z'),
  serviceName: 'Career reading', serviceDurationMinutes: 30, pricePaise: 49900, currency: 'INR',
};
const who = { name: 'Asha Rao', timezone: 'Asia/Kolkata' };

describe('email templates', () => {
  it('covers every notification template', () => {
    assert.deepEqual([...EMAIL_TEMPLATE_KEYS].sort(), Object.keys(TEMPLATES).sort());
  });

  it('confirmed: greeting, local time, service, amount, reference and link', () => {
    const m = renderEmail('booking.confirmed', who, booking, { appUrl: 'https://app.example.com/' });
    assert.equal(m.subject, 'Your consultation is confirmed');
    for (const part of ['Hi Asha,', 'Sunday, 20 December 2026', '10:30 AM', '11:00 AM', 'IST', 'Career reading · 30 min', '₹499', 'ABCD1234', 'https://app.example.com/sessions/abcd1234-0000-4000-8000-000000000000']) {
      assert.ok(m.text.includes(part), `text missing ${part}`);
      assert.ok(m.html.includes(part), `html missing ${part}`);
    }
    assert.match(m.html, /^<!DOCTYPE html>/);
  });

  it('proposal shows proposed and current time; no amount outside confirmation', () => {
    const m = renderEmail('booking.reschedule_proposed', who, booking);
    assert.ok(m.text.includes('Proposed time: Monday, 21 December 2026, 11:30 AM'));
    assert.ok(m.text.includes('Current time: Sunday, 20 December 2026'));
    assert.ok(!m.text.includes('₹'));
    assert.ok(m.text.includes('Open the ASTRA app'));
  });

  it('escapes HTML and falls back without name or booking', () => {
    const m = renderEmail('booking.cancelled', { name: '<b>x</b>' }, { ...booking, serviceName: '<script>' });
    assert.ok(!m.html.includes('<script>') && m.html.includes('&lt;script&gt;'));
    const bare = renderEmail('booking.cancelled', {}, null);
    assert.ok(bare.text.startsWith('Hello,'));
    assert.throws(() => renderEmail('nope', {}, null));
  });
});
