// Calendar adapter: request shape and error normalisation, with a fake fetch (never calls Google).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleCalendar, eventIdFor, GoogleConflictError } from '../../../src/integrations/google/calendar.js';
import { GoogleRejectedError, GoogleUnavailableError } from '../../../src/integrations/google/oauth.js';

const ID = '0b9f3c1e-2a4d-4e8f-9c10-1234567890ab';

function make(respond) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { calls, cal: createGoogleCalendar({ clientId: 'cid', clientSecret: 'csecret', fetchImpl, timeoutMs: 1000 }) };
}
const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });

describe('google calendar adapter', () => {
  it('derives a valid deterministic event id', () => {
    assert.equal(eventIdFor(ID), `astra${ID.replaceAll('-', '')}`);
    assert.match(eventIdFor(ID), /^[a-v0-9]{5,1024}$/);
  });

  it('inserts with a Meet create request and normalises the join link', async () => {
    const { cal, calls } = make(() =>
      json(200, { id: eventIdFor(ID), status: 'confirmed', conferenceData: { entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc' }] } }),
    );
    const r = await cal.insertEvent('tok', { consultationId: ID, startsAt: 0, endsAt: 3600000, summary: 's', attendees: ['c@example.test'] });
    assert.deepEqual(r, { eventId: eventIdFor(ID), joinUrl: 'https://meet.google.com/abc', status: 'confirmed' });
    assert.match(calls[0].url, /conferenceDataVersion=1/);
    assert.equal(calls[0].init.headers.authorization, 'Bearer tok');
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.conferenceData.createRequest.requestId, ID);
    assert.deepEqual(body.attendees, [{ email: 'c@example.test' }]);
  });

  it('maps provider statuses to normalised errors', async () => {
    const cases = [
      [409, GoogleConflictError],
      [429, GoogleUnavailableError],
      [503, GoogleUnavailableError],
      [401, GoogleRejectedError],
      [403, GoogleRejectedError],
    ];
    for (const [status, Err] of cases) {
      const { cal } = make(() => json(status, {}));
      await assert.rejects(cal.insertEvent('tok', { consultationId: ID, startsAt: 0, endsAt: 1 }), Err);
    }
    const { cal } = make(() => {
      throw new TypeError('fetch failed');
    });
    await assert.rejects(cal.getEvent('tok', 'x'), GoogleUnavailableError);
  });

  it('treats a missing event as null on get and success on delete', async () => {
    const { cal } = make(() => json(404, {}));
    assert.equal(await cal.getEvent('tok', 'x'), null);
    const gone = make(() => json(410, {}));
    assert.equal(await gone.cal.deleteEvent('tok', 'x'), true);
  });

  it('refreshes the access token and reports a revoked grant as rejected', async () => {
    const ok = make(() => json(200, { access_token: 'at', expires_in: 1200 }));
    assert.deepEqual(await ok.cal.refreshAccessToken('rt'), { accessToken: 'at', expiresInSeconds: 1200 });
    assert.equal(new URLSearchParams(ok.calls[0].init.body.toString()).get('refresh_token'), 'rt');
    const bad = make(() => json(400, { error: 'invalid_grant' }));
    await assert.rejects(bad.cal.refreshAccessToken('rt'), (e) => e instanceof GoogleRejectedError && /refresh_rejected/.test(e.message));
  });
});
