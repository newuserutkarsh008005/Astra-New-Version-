// In-memory Google Calendar adapter for tests. Never calls Google.
import { GoogleConflictError, eventIdFor } from '../../../src/integrations/google/calendar.js';
import { GoogleUnavailableError } from '../../../src/integrations/google/oauth.js';

export function createFakeCalendar() {
  const events = new Map();
  const fake = {
    events,
    refreshes: 0,
    failNext: null, // an Error thrown by the next call
    lostInsert: false, // the next insert stores the event, then throws as if the response was lost
    calls: [],
    take() {
      const err = fake.failNext;
      fake.failNext = null;
      if (err) throw err;
    },
    async refreshAccessToken(refreshToken) {
      fake.calls.push('refresh');
      fake.take();
      fake.refreshes += 1;
      fake.lastRefreshToken = refreshToken;
      return { accessToken: `access-${fake.refreshes}`, expiresInSeconds: 3600 };
    },
    async insertEvent(_token, { consultationId, startsAt, endsAt, attendees }) {
      fake.calls.push('insert');
      fake.take();
      const eventId = eventIdFor(consultationId);
      if (events.has(eventId)) throw new GoogleConflictError();
      const event = { eventId, joinUrl: `https://meet.example.test/${eventId.slice(-8)}`, status: 'confirmed', startsAt, endsAt, attendees };
      events.set(eventId, event);
      if (fake.lostInsert) {
        fake.lostInsert = false;
        throw new GoogleUnavailableError('timeout');
      }
      return { eventId, joinUrl: event.joinUrl, status: event.status };
    },
    async getEvent(_token, eventId) {
      fake.calls.push('get');
      fake.take();
      const e = events.get(eventId);
      return e ? { eventId, joinUrl: e.joinUrl, status: e.status } : null;
    },
    async patchEvent(_token, eventId, { startsAt, endsAt }) {
      fake.calls.push('patch');
      fake.take();
      const e = events.get(eventId);
      Object.assign(e, { startsAt, endsAt });
      return { eventId, joinUrl: e.joinUrl, status: e.status };
    },
    async deleteEvent(_token, eventId) {
      fake.calls.push('delete');
      fake.take();
      events.delete(eventId);
      return true;
    },
  };
  return fake;
}
