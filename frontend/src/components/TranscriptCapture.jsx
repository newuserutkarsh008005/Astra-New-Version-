import { useEffect, useRef, useState } from 'react';
import { api, describeError, isApiError } from '../lib/api/index.js';
import { SEGMENT_BATCH, STUDIO_ERRORS, captureOrigin, makeSegments } from '../lib/studio.js';
import Button from '../ui/Button.jsx';
import { useT } from '../i18n/LangProvider.jsx';

// Browser speech recognition → POST /consultations/:id/segments (API.md §8). Chrome only.
const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : undefined;
const FLUSH_MS = 10_000;
const LANGS = [{ code: 'en-IN', tag: 'en', label: 'English' }, { code: 'hi-IN', tag: 'hi', label: 'हिन्दी / Hinglish' }];
const STOP_CODES = new Set(['CONSENT_REQUIRED', 'TRANSCRIPT_CLOSED', 'OUTSIDE_SESSION_WINDOW', 'BOOKING_NOT_ACTIVE']);

export default function TranscriptCapture({ consultation }) {
  const { t } = useT();
  const [on, setOn] = useState(false);
  const [sent, setSent] = useState(0);
  const [lines, setLines] = useState([]);
  const [error, setError] = useState(null);
  const [langCode, setLangCode] = useState('hi-IN');
  const rec = useRef(null);
  const queue = useRef([]);
  const used = useRef(new Set());
  const heard = useRef(Date.now());
  const wantOn = useRef(false);
  const origin = captureOrigin(consultation.startsAt);

  async function flush() {
    while (queue.current.length) {
      const batch = queue.current.slice(0, SEGMENT_BATCH);
      try {
        const res = await api.post(`/consultations/${consultation.id}/segments`, { segments: batch });
        queue.current.splice(0, batch.length);
        setSent((n) => n + (res?.accepted ?? batch.length));
      } catch (err) {
        setError(describeError(err, STUDIO_ERRORS));
        if (isApiError(err) && STOP_CODES.has(err.code)) { queue.current = []; stop(); }
        return;
      }
    }
  }

  function stop() {
    wantOn.current = false;
    setOn(false);
    rec.current?.stop();
  }

  function start() {
    setError(null);
    const r = new Recognition();
    r.continuous = true;
    r.interimResults = false;
    const lang = LANGS.find((l) => l.code === langCode) ?? LANGS[0];
    r.lang = lang.code;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (!e.results[i].isFinal) continue;
        const text = e.results[i][0].transcript;
        const now = Date.now();
        const segs = makeSegments({ text, startAt: heard.current, endAt: now, origin, used: used.current, language: lang.tag });
        heard.current = now;
        if (segs.length) {
          queue.current.push(...segs);
          setLines((l) => [...l.slice(-4), text.trim()]);
        }
      }
    };
    r.onerror = (e) => { if (e.error === 'not-allowed') { setError(t('Microphone access was blocked.')); stop(); } };
    r.onend = () => { if (wantOn.current) r.start(); else flush(); }; // Chrome stops after silence; keep going
    rec.current = r;
    wantOn.current = true;
    heard.current = Date.now();
    r.start();
    setOn(true);
  }

  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(flush, FLUSH_MS);
    return () => clearInterval(id);
  });
  useEffect(() => () => { wantOn.current = false; rec.current?.stop(); }, []);

  if (!Recognition) {
    return <p className="muted">{t('Live transcription needs Google Chrome on a computer.')}</p>;
  }
  return (
    <div className="studio-capture">
      <div className="studio-row">
        {on
          ? <Button variant="ghost" onClick={stop}>{t('Stop transcript')}</Button>
          : <Button onClick={start}>{t('Start transcript')}</Button>}
        <select aria-label={t('Transcript language')} value={langCode} disabled={on} onChange={(e) => setLangCode(e.target.value)}>
          {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
        </select>
        <span className="muted">{on ? t('Listening on this microphone') : t('Off')} · {sent} {t('lines saved')}</span>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {lines.length > 0 && <ul className="studio-lines">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
}
