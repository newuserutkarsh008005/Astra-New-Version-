// Google Calendar adapter for the owner's Meet links (ADR 0003, ADR 0011). No recording is requested.
// The event id is derived from the consultation id, so a repeated insert after a lost response
// answers 409 and the caller reads the existing event instead of creating a second one.
// Normalised errors: GoogleUnavailableError (network, timeout, 5xx, 429: retry later) and
// GoogleRejectedError (4xx: permanent until a person fixes it). Raw provider bodies and tokens are never logged.
import { GOOGLE_TOKEN_URL, GoogleRejectedError, GoogleUnavailableError } from './oauth.js';

export const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const DEFAULT_TIMEOUT_MS = 8000;

/** Calendar event ids allow base32hex characters (a-v, 0-9), 5–1024 long. */
export function eventIdFor(consultationId) {
  return `astra${String(consultationId).replaceAll('-', '').toLowerCase()}`;
}

export class GoogleConflictError extends Error {
  constructor() {
    super('Google calendar event already exists');
    this.name = 'GoogleConflictError';
  }
}

export function createGoogleCalendar({
  clientId,
  clientSecret,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  calendarId = 'primary',
}) {
  async function call(url, init, { okMissing = false } = {}) {
    let res;
    try {
      res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new GoogleUnavailableError(err?.name === 'TimeoutError' ? 'timeout' : 'network');
    }
    if (okMissing && (res.status === 404 || res.status === 410)) return null;
    if (res.status === 409) throw new GoogleConflictError();
    if (res.status === 429 || res.status >= 500) throw new GoogleUnavailableError(`status_${res.status}`);
    if (res.status === 401) throw new GoogleRejectedError('calendar_unauthorized');
    if (!res.ok) throw new GoogleRejectedError(`calendar_status_${res.status}`);
    if (res.status === 204) return {};
    try {
      return await res.json();
    } catch {
      throw new GoogleUnavailableError('bad_body');
    }
  }

  const eventsUrl = `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`;
  const auth = (accessToken) => ({ authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' });

  function normalise(event) {
    if (!event) return null;
    const video = event.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video');
    return { eventId: event.id, joinUrl: video?.uri ?? event.hangoutLink ?? null, status: event.status ?? null };
  }

  return {
    /** Exchanges the stored refresh token for a fresh access token. */
    async refreshAccessToken(refreshToken) {
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      });
      let data;
      try {
        data = await call(GOOGLE_TOKEN_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body,
        });
      } catch (err) {
        if (err instanceof GoogleRejectedError) throw new GoogleRejectedError('refresh_rejected');
        throw err;
      }
      if (typeof data?.access_token !== 'string') throw new GoogleUnavailableError('bad_body');
      return { accessToken: data.access_token, expiresInSeconds: Number(data.expires_in) || 3600 };
    },

    async insertEvent(accessToken, { consultationId, startsAt, endsAt, summary, attendees = [] }) {
      const event = {
        id: eventIdFor(consultationId),
        summary,
        start: { dateTime: new Date(startsAt).toISOString() },
        end: { dateTime: new Date(endsAt).toISOString() },
        attendees: attendees.map((email) => ({ email })),
        conferenceData: {
          createRequest: { requestId: consultationId, conferenceSolutionKey: { type: 'hangoutsMeet' } },
        },
      };
      const url = `${eventsUrl}?conferenceDataVersion=1&sendUpdates=none`;
      return normalise(await call(url, { method: 'POST', headers: auth(accessToken), body: JSON.stringify(event) }));
    },

    async getEvent(accessToken, eventId) {
      const url = `${eventsUrl}/${encodeURIComponent(eventId)}`;
      return normalise(await call(url, { method: 'GET', headers: auth(accessToken) }, { okMissing: true }));
    },

    async patchEvent(accessToken, eventId, { startsAt, endsAt }) {
      const url = `${eventsUrl}/${encodeURIComponent(eventId)}?sendUpdates=none`;
      const body = JSON.stringify({
        start: { dateTime: new Date(startsAt).toISOString() },
        end: { dateTime: new Date(endsAt).toISOString() },
      });
      return normalise(await call(url, { method: 'PATCH', headers: auth(accessToken), body }));
    },

    /** Deleting an event that is already gone counts as success. */
    async deleteEvent(accessToken, eventId) {
      const url = `${eventsUrl}/${encodeURIComponent(eventId)}?sendUpdates=none`;
      await call(url, { method: 'DELETE', headers: auth(accessToken) }, { okMissing: true });
      return true;
    },
  };
}
