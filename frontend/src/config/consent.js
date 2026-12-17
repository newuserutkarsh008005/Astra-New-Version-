/**
 * Booking consent copy and version.
 *
 * DRAFT — PENDING OWNER APPROVAL. The backend accepts any textVersion string (1–40 chars) and offers no
 * endpoint for the approved wording (see docs/BACKEND-DEPENDENCIES.md, M3). This text has not been
 * legally reviewed. While CONSENT_APPROVED is false the UI must label the text as a draft and must not
 * submit it as production consent. Change the text, bump the version, and flip the flag only once the
 * owner has approved the wording.
 */
export const CONSENT_APPROVED = false;
// Local testing only: the Vite dev server may submit the draft so the transcript/AI flow can be tested.
// Production builds never do (import.meta.env.DEV is false there). Dev records carry a "-dev" version.
export const DEV_CONSENT = import.meta.env?.DEV === true && !CONSENT_APPROVED;
export const CONSENT_TEXT_VERSION = DEV_CONSENT ? 'consent-v1-dev' : 'consent-v1';

export const CONSENT_TEXT = Object.freeze({
  title: 'Recording and transcription',
  body: [
    'Your consultation may be recorded and transcribed so your astrologer can refer back to it.',
    'With your permission, the transcript may also be processed by an AI service to prepare a written summary for you.',
    'You can change these choices later from the consultation page.',
  ],
  allowLabel: 'I agree to recording and transcription of this consultation',
});

/** True only when the copy may be sent as real consent. */
export const canSubmitConsent = () => (CONSENT_APPROVED === true || DEV_CONSENT) && CONSENT_TEXT_VERSION.length >= 1 && CONSENT_TEXT_VERSION.length <= 40;
