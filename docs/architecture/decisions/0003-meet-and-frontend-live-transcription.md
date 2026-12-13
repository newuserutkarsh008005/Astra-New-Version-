# 0003 — Google Meet plus live transcription in the browser, with no recording

- **Status:** Accepted on 2026-12-13 under authority the project owner delegated in chat ("giving you full authority"). Marked for the owner's re-review; reopen with a new ADR if they disagree.
- **Date:** 2026-12-13
- **Decision owner:** Project owner (D-06, D-23, D-24, D-25)

## Context

- ARCHITECTURE.md §8.2–§8.4 and §6.5 assume that:
  - consultations are recorded;
  - the recording is ingested into ASTRA and stored;
  - a transcription provider turns the audio into text;
  - the transcript is kept and used for consultation history.
- The free-tier constraints make that path expensive or fragile (FREE-TIER-CONSTRAINTS.md):
  - audio needs object storage well beyond the ~1 GB free tier;
  - free transcription quotas are small;
  - large files strain a 512 MB instance.
- The old project uploaded a Meet recording from Google Drive and sent the audio to Gemini. That needed Drive access and depended on Meet recording, which is not available on every Google account type.
- The owner answered (Q8): "leave storage instead try live transcript over frontend and give summary over it."

## Considered alternatives

1. **Meet recording, then audio transcription in the backend** (the ARCHITECTURE.md path). Needs recording to be available on the owner's account, Drive access, audio storage and a transcription quota. Rejected because of storage and quota limits.
2. **Recording in the browser, with upload of the audio.** Same storage and transcription costs, plus large uploads through a weak instance. Rejected.
3. **A third-party meeting bot or transcription service.** Paid, or with very small free quotas, and it sends the whole conversation to another party. Rejected.
4. **No transcription; the astrologer writes notes by hand.** Always possible, and kept as the fallback (`NO_TRANSCRIPT`), but it loses the AI summary the owner wants.
5. **Live transcription in each participant's browser, sending text only (selected).**

## Selected approach

- **Video:** each confirmed booking gets a Google Calendar event with a Meet link, created on the owner's calendar by a background job (D-23, R-CON-1). Meet recording is not used.
- **Transcription:** if the customer consented, each participant's app transcribes **its own microphone** live in the browser and posts text segments to the backend (D-06). No audio ever reaches the backend.
- **Segment intake** (R-CON-4):
  - only from the booking's customer or the astrologer, only for that booking, only within the session window;
  - each segment carries the speaker's role, a client sequence number and timestamps;
  - idempotent on (booking, speaker, sequence);
  - size- and rate-limited;
  - never logged.
- **After the session:** the backend merges both sides by timestamp and queues the AI job (R-CON-5).
- **AI:** Gemini free tier produces the summary and the report draft (D-25), after names and contact details are stripped. Quota errors move the job to `WAITING_QUOTA`.
- **Retention:** only the summary and insights are kept. The merged transcript is deleted as soon as the summary succeeds, and in any case after a maximum hold (proposed 7 days, C-4) (D-24).
- **Fallback:** if no segments arrive, the consultation is marked `NO_TRANSCRIPT` and the astrologer writes the report by hand.
- The speech-recognition code is frontend work and is outside this repository. The backend owns only the segment API, the merge, the jobs and retention.

## Reasons

- No audio storage, no transcription provider and no large files: it fits the free tier.
- Less personal data held: the transcript is temporary and nobody can read it.
- Meet is free and familiar to customers.
- It keeps the AI summary the owner wants.

## Consequences

- **Quality depends on the browser.** Recognition quality, Hindi and Hinglish support, and browser coverage are uncertain (FREE-TIER-CONSTRAINTS.md §5, V-11). Summaries may be weaker than with server-side transcription.
- **Privacy disclosure.** Chrome's speech recognition may send audio to Google, and Gemini's free tier may use content to improve Google's products. The consent text must say both (R-CON-2).
- **Trust in the client.** Segments come from the clients and could be edited or faked by a participant. They are input for a summary, not evidence; disputes (D-27) never rely on transcript text.
- **Dependency on the owner's Google connection.** Meet creation (and Gmail, D-13) depends on one encrypted refresh token with the `calendar.events` scope. The OAuth app must be published so the token does not expire after ~7 days (V-10); a failed refresh raises an admin alert (M-13).
- **No history from transcripts.** Consultation history is built from summaries and reports only.
- **ARCHITECTURE.md changes needed when this record is accepted:**
  - §6.5 and §8.2–§8.4: replace recording ingestion and audio transcription with segment intake, merge and temporary transcripts;
  - §11: remove the transcription provider and audio storage from the free-tier analysis.

## Revisit conditions

- Browser transcription proves too poor in Hindi or Hinglish to produce useful summaries (V-11 or real use).
- A free or affordable server-side transcription option with enough quota becomes available and the owner wants better quality.
- The owner decides to keep transcripts or recordings.
- Google changes Meet, Calendar API or Web Speech terms in a way that breaks this flow.
