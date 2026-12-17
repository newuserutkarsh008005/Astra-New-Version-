import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, isApiError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { formatPaise } from '../lib/money.js';
import { formatDate, formatTime, secondsUntil } from '../lib/time.js';
import { bookingWindow, isLiveHold, monthGrid, monthLabel, monthOf, openSlotsByDate, refundLines, shiftMonth } from '../lib/booking.js';
import { CONSENT_TEXT, CONSENT_TEXT_VERSION, canSubmitConsent } from '../config/consent.js';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { FormError } from '../ui/Field.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import { Icon } from '../ui/Icon.jsx';
import { PAY_ERRORS, checkoutOptions, loadRazorpay, verifyBody, waitForConfirmation } from '../lib/checkout.js';
import { fmtDob } from './Charts.jsx';
import { useT } from '../i18n/LangProvider.jsx';

const STEPS = ['Chart', 'Date', 'Time', 'Review'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const BOOK_ERRORS = {
  SLOT_UNAVAILABLE: 'That time was just taken. Please choose another slot.',
  OUTSIDE_BOOKING_WINDOW: 'That time is outside the booking window. Please choose another slot.',
  CONCURRENT_UPDATE: 'Someone booked at the same moment. Please try again.',
  CONFIG_MISSING: 'Booking isn’t set up yet. Please try again later.',
  SERVICE_INACTIVE: 'That service is no longer offered. Please choose another.',
  BAD_REQUEST: 'That service is longer than this slot. Choose another time or service.',
  NOT_FOUND: 'That service or chart no longer exists. Please choose again.',
};

function Countdown({ until, onDone }) {
  const [s, setS] = useState(() => secondsUntil(until));
  useEffect(() => {
    const t = setInterval(() => setS(secondsUntil(until)), 1000);
    return () => clearInterval(t);
  }, [until]);
  useEffect(() => { if (s <= 0) onDone?.(); }, [s, onDone]);
  const mm = String(Math.floor(Math.max(s, 0) / 60)).padStart(2, '0');
  const ss = String(Math.max(s, 0) % 60).padStart(2, '0');
  return <span className="clock mono" role="timer" aria-live="off" aria-label={`${mm} minutes ${ss} seconds left`}>{mm}:{ss}</span>;
}

function HoldView({ id, tz, onReleased }) {
  const qc = useQueryClient();
  const { t, tx } = useT();
  const [payState, setPayState] = useState('idle'); // idle | opening | verifying | unconfirmed
  const [payErr, setPayErr] = useState(null);
  const paying = useRef(false); // blocks a second click before React re-renders
  const q = useQuery({ queryKey: qk.booking(id), queryFn: () => api.get(`/bookings/${id}`) });
  const done = () => { qc.invalidateQueries({ queryKey: qk.bookings }); qc.invalidateQueries({ queryKey: qk.consultations }); };
  const abandon = useMutation({
    mutationFn: () => api.post(`/bookings/${id}/abandon`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: qk.bookings }); qc.invalidateQueries({ queryKey: ['availability'] }); onReleased(); },
  });

  async function settle(body) {
    setPayState('verifying');
    try {
      const r = body ? await api.post('/payments/verify', body) : null;
      if (r?.bookingStatus === 'CONFIRMED') { qc.setQueryData(qk.booking(id), (b) => ({ ...b, status: 'CONFIRMED' })); done(); setPayState('idle'); return; }
    } catch (e) {
      // Leave a trace so a failed confirmation can be diagnosed later.
      console.warn('[payments/verify] failed', { code: e?.code, status: e?.status, requestId: e?.requestId });
      setPayErr(describeError(e, PAY_ERRORS));
    }
    await recheck();
  }

  // Re-read the booking from the server. Success is shown only when the server says CONFIRMED.
  async function recheck() {
    setPayState('verifying');
    // Webhook fallback: the server may confirm the payment on its own.
    const b = await waitForConfirmation(() => api.get(`/bookings/${id}`)).catch(() => null);
    if (b) qc.setQueryData(qk.booking(id), b);
    if (b?.status === 'CONFIRMED') { setPayErr(null); done(); setPayState('idle'); } else setPayState('unconfirmed');
  }

  async function pay() {
    if (paying.current) return;
    paying.current = true;
    setPayErr(null); setPayState('opening');
    try {
      const order = await api.post('/payments/orders', { bookingId: id });
      const Razorpay = await loadRazorpay();
      const rz = new Razorpay(checkoutOptions(order, {
        onPaid: (resp) => { paying.current = false; settle(verifyBody(resp)); },
        onDismiss: () => { paying.current = false; setPayState('idle'); },
      }));
      rz.on?.('payment.failed', (e) => setPayErr(e?.error?.description || 'The payment didn’t go through. No money has been taken.'));
      rz.open();
    } catch (e) {
      paying.current = false;
      setPayErr(isApiError(e) ? describeError(e, PAY_ERRORS) : e.message);
      setPayState('idle');
    }
  }

  if (q.isPending) return <Skeleton h="200px" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load your hold" />;
  const b = q.data;
  const live = isLiveHold(b);
  const confirmed = b.status === 'CONFIRMED';
  return (
    <section className="step-pane" aria-labelledby="hold-h">
      <p className="meta-u"><StatusBadge status={live || confirmed ? b.status : b.status === 'PENDING_PAYMENT' ? 'EXPIRED' : b.status} /></p>
      <h2 id="hold-h" className="display" style={{ fontSize: 'clamp(1.6rem,4vw,2.4rem)' }}>{formatDate(b.startsAt, { timeZone: tz })}, {formatTime(b.startsAt, { timeZone: tz })}</h2>
      {confirmed ? (
        <>
          <div className="notice" role="status"><Icon name="check" /><span>{t('Payment received. Your session is confirmed. We’ll share the meeting link before it starts.')}</span></div>
          <div className="step-nav"><Button to={`/sessions/${id}`}>View session</Button><Button variant="ghost" to="/sessions">All sessions</Button></div>
        </>
      ) : live ? (
        <>
          <div className="hold"><span>{t('Slot held for you. Time left:')}</span><Countdown until={b.holdExpiresAt} onDone={() => q.refetch()} /></div>
          <p className="total"><span className="meta-u">{t('To pay')}</span> <span className="price">{formatPaise(b.pricePaise, b.currency)}</span></p>
          {payState === 'verifying' && <p className="meta" role="status">{t('Confirming your payment…')}</p>}
          {payState === 'unconfirmed' && <div className="notice"><Icon name="info" /><span>{t('We haven’t received confirmation yet. If you paid, it will be confirmed automatically; check back here in a few minutes. Otherwise you can try again.')}</span></div>}
          {payState === 'unconfirmed' && <div className="step-nav"><Button variant="ghost" onClick={recheck}>Check payment again</Button></div>}
          <FormError>{tx(payErr || (abandon.isError ? describeError(abandon.error) : null))}</FormError>
          <div className="step-nav">
            <Button variant="secondary" busy={abandon.isPending} disabled={payState !== 'idle' && payState !== 'unconfirmed'} onClick={() => abandon.mutate()}>Release hold</Button>
            <Button busy={payState === 'opening' || payState === 'verifying'} disabled={abandon.isPending} onClick={pay}>{t('Pay {amount}', { amount: formatPaise(b.pricePaise, b.currency) })}</Button>
          </div>
          <p className="meta">{t('Payment is handled securely by Razorpay. ASTRA never sees your card details.')}</p>
        </>
      ) : (
        <>
          <p>{t(q.isFetching ? 'Checking for a late payment…' : 'This hold has ended and the slot has been released.')}</p>
          {(payState !== 'idle' || payErr) && <p className="meta">{t('If you paid, it will be confirmed or refunded automatically.')}</p>}
          <div className="step-nav">
            {(payState !== 'idle' || payErr) && <Button variant="ghost" busy={q.isFetching} onClick={() => q.refetch()}>Check payment again</Button>}
            <Button onClick={onReleased}>Choose another time</Button>
          </div>
        </>
      )}
    </section>
  );
}

export default function Book() {
  const qc = useQueryClient();
  const { t, tx } = useT();
  const [params, setParams] = useSearchParams();
  const holdId = params.get('hold');
  const [chartId, setChartId] = useState(params.get('chart') || '');
  const [step, setStep] = useState(params.get('chart') ? 1 : 0);
  const [date, setDate] = useState(null);
  const [slot, setSlot] = useState(null);
  const [month, setMonth] = useState(null);

  const config = useQuery({ queryKey: qk.availabilityConfig, queryFn: () => api.get('/availability/config') });
  const services = useQuery({ queryKey: ['services'], queryFn: () => api.get('/services') });
  const [serviceId, setServiceId] = useState('');
  const service = services.data?.find?.((x) => x.id === serviceId);
  const charts = useQuery({ queryKey: qk.charts, queryFn: () => api.get('/customers/me/charts') });
  const slots = useQuery({ queryKey: qk.slots('window', ''), queryFn: () => api.get('/availability/slots'), enabled: !holdId });

  const cfg = config.data;
  const win = useMemo(() => (cfg ? bookingWindow(cfg) : null), [cfg]);
  const open = useMemo(() => openSlotsByDate(slots.data ?? []), [slots.data]);
  const curMonth = month ?? (open.size ? monthOf([...open.keys()].sort()[0]) : win ? monthOf(win.from) : null);
  const chart = charts.data?.find((c) => c.id === chartId);

  useEffect(() => { if (charts.data && chartId && !chart) { setChartId(''); setStep(0); } }, [charts.data, chartId, chart]);

  const create = useMutation({
    retry: false, // booking creation is never repeated automatically
    mutationFn: () => api.post('/bookings', { startsAt: slot.startsAt, chartId, ...(serviceId ? { serviceId } : {}), consent: { allow: canSubmitConsent(), textVersion: CONSENT_TEXT_VERSION } }),
    onSuccess: (b) => { qc.invalidateQueries({ queryKey: qk.bookings }); setParams({ hold: b.id }); },
    onError: (err) => {
      if (isApiError(err) && err.code === 'ACTIVE_HOLD_EXISTS' && err.details?.bookingId) setParams({ hold: err.details.bookingId });
      if (isApiError(err) && err.code === 'SLOT_UNAVAILABLE') { setSlot(null); setStep(2); qc.invalidateQueries({ queryKey: ['availability'] }); }
    },
  });

  const reset = () => { setParams({}); setSlot(null); setDate(null); setStep(chartId ? 1 : 0); create.reset(); };

  const head = (
    <div className="page-head"><div><p className="crumb">{t('Your Astrologer')}</p><h1 className="display">{t('Book a session')}</h1></div></div>
  );
  if (config.isPending || charts.isPending) return <>{head}<Skeleton h="320px" /></>;
  if (config.isError && isApiError(config.error) && config.error.code === 'CONFIG_MISSING') {
    return <>{head}<EmptyState title="Booking opens soon" action={<Button variant="secondary" to="/astrologer">About your astrologer</Button>}>{t('Your astrologer hasn’t published a schedule yet. Once they do, open dates will appear here.')}</EmptyState></>;
  }
  if (config.isError) return <>{head}<ErrorState error={config.error} onRetry={() => config.refetch()} title="Booking isn't available right now" /></>;
  if (charts.isError) return <>{head}<ErrorState error={charts.error} onRetry={() => charts.refetch()} title="Couldn't load your charts" /></>;
  if (holdId) return <div className="book-page">{head}<HoldView id={holdId} tz={cfg.timezone} onReleased={reset} /></div>;
  if (charts.data.length === 0) {
    return <>{head}<EmptyState title="Add a birth chart first" action={<Button to="/charts">Go to charts</Button>}>{t('Every session is read from one birth chart. Add yours, or the person you’re booking for, then come back.')}</EmptyState></>;
  }

  const canNext = [!!chart, !!date, !!slot, true][step];
  const tz = cfg.timezone;
  const cells = curMonth ? monthGrid(curMonth) : [];
  const minMonth = monthOf(win.from); const maxMonth = monthOf(win.to);
  const bookErr = create.isError && !(isApiError(create.error) && create.error.code === 'ACTIVE_HOLD_EXISTS') ? describeError(create.error, BOOK_ERRORS) : null;

  return (
    <div className="book-page">
      {head}
      <ol className="steps" aria-label={t('Booking steps')}>
        {STEPS.map((s, i) => (
          <li key={s} className={i < step ? 'done' : i === step ? 'cur' : ''} aria-current={i === step ? 'step' : undefined}><span className="n">{i + 1}</span> {t(s)}</li>
        ))}
      </ol>
      <div className="steps-sm" aria-hidden="true"><span className="meta">{t('Step {n} of 4', { n: step + 1 })} · {t(STEPS[step])}</span><div className="bar"><i style={{ width: `${((step + 1) / 4) * 100}%` }} /></div></div>

      <div className="book">
        <div>
          {step === 0 && (
            <>
            {Array.isArray(services.data) && services.data.length > 0 && (
              <fieldset className="step-pane">
                <legend className="step-q">{t('Which service?')}</legend>
                <label className="chart-opt">
                  <input type="radio" name="service" value="" checked={!serviceId} onChange={() => setServiceId('')} />
                  <span className="co-txt"><b>{t('Standard session')}</b><span className="meta">{formatPaise(cfg.sessionPricePaise, cfg.currency)}</span></span>
                </label>
                {services.data.map((s) => (
                  <label key={s.id} className="chart-opt">
                    <input type="radio" name="service" value={s.id} checked={serviceId === s.id} onChange={() => setServiceId(s.id)} />
                    <span className="co-txt"><b>{s.name}</b><span className="meta">{s.durationMinutes} min · {formatPaise(s.pricePaise, cfg.currency)}{s.description ? ` · ${s.description}` : ''}</span></span>
                  </label>
                ))}
              </fieldset>
            )}
            <fieldset className="step-pane">
              <legend className="step-q">{t('Who is this session for?')}</legend>
              {charts.data.map((c) => (
                <label key={c.id} className="chart-opt">
                  <input type="radio" name="chart" value={c.id} checked={chartId === c.id} onChange={() => setChartId(c.id)} />
                  <span className="co-txt"><b>{c.label}</b><span className="meta">{fmtDob(c.dateOfBirth)} · {c.placeText}</span></span>
                </label>
              ))}
              <p className="meta co-link"><Link to="/charts">{t('Add or edit charts')}</Link></p>
            </fieldset>
            </>
          )}

          {step === 1 && (
            <section className="step-pane" aria-labelledby="d-h">
              <h2 id="d-h" className="sec-head meta-u">{t('Pick a date')} <span className="muted">· {t('times in {tz}', { tz })}</span></h2>
              {slots.isPending ? <Skeleton h="280px" /> : slots.isError ? (
                <ErrorState error={slots.error} onRetry={() => slots.refetch()} title="Couldn't load availability" />
              ) : open.size === 0 ? (
                <EmptyState title="No open slots right now">{t('Every slot in the booking window is taken. New dates open daily; please check back.')}</EmptyState>
              ) : (
                <div className="month">
                  <div className="month-head">
                    <button type="button" className="icon-btn" aria-label={t('Previous month')} disabled={curMonth <= minMonth} onClick={() => setMonth(shiftMonth(curMonth, -1))}><Icon name="l" /></button>
                    <b aria-live="polite">{monthLabel(curMonth)}</b>
                    <button type="button" className="icon-btn" aria-label={t('Next month')} disabled={curMonth >= maxMonth} onClick={() => setMonth(shiftMonth(curMonth, 1))}><Icon name="r" /></button>
                  </div>
                  <div className="grid7">
                    {WEEKDAYS.map((w) => <span key={w} className="wd" aria-hidden="true">{t(w)}</span>)}
                    {cells.map((d, i) => {
                      if (!d) return <span key={`p${i}`} aria-hidden="true" />;
                      const n = open.get(d)?.length ?? 0;
                      return (
                        <button key={d} type="button" className={`day${d === win.today ? ' today' : ''}`} disabled={!n} aria-pressed={date === d}
                          aria-label={`${formatDate(`${d}T12:00:00Z`, { timeZone: 'UTC' })}, ${n ? t('{n} open', { n }) : t('no open slots')}`}
                          onClick={() => { setDate(d); setSlot(null); }}>
                          {Number(d.slice(8))}{n > 0 && <span className="cnt">{n}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {step === 2 && (
            <section className="step-pane" aria-labelledby="t-h">
              <h2 id="t-h" className="sec-head meta-u">{formatDate(`${date}T12:00:00Z`, { timeZone: 'UTC' })} <span className="muted">· {tz}</span></h2>
              {bookErr && <FormError>{tx(bookErr)}</FormError>}
              <div className="slots" role="radiogroup" aria-labelledby="t-h">
                {(open.get(date) ?? []).map((s) => (
                  <button key={s.startsAt} type="button" role="radio" aria-checked={slot?.startsAt === s.startsAt} className="slot" onClick={() => setSlot(s)}>
                    <span className="tm">{s.start}</span> <span className="meta">{t('to')} {s.end}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {step === 3 && (
            <section className="step-pane" aria-labelledby="r-h">
              <h2 id="r-h" className="sec-head meta-u">{t('Review and hold')}</h2>
              <div className="consent">
                <p><b>{CONSENT_TEXT.title}</b> <span className="badge b-warn">{t('Draft · not yet approved')}</span></p>
                {CONSENT_TEXT.body.map((p) => <p key={p}>{p}</p>)}
                <label className="check"><input type="checkbox" disabled checked={false} readOnly /> <span>{CONSENT_TEXT.allowLabel}</span></label>
                <p className="meta">{t('This wording is awaiting approval, so it can’t be agreed to yet. Your booking is sent with recording consent off.')}</p>
              </div>
              <FormError>{tx(bookErr)}</FormError>
              <p className="meta">{t('Holding reserves this slot for {n} minutes while you pay.', { n: cfg.holdMinutes })}</p>
            </section>
          )}

          <div className="step-nav">
            {step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={create.isPending}>Back</Button>}
            {step < 3 ? (
              <Button onClick={() => setStep(step + 1)} disabled={!canNext}>Continue</Button>
            ) : (
              <Button onClick={() => create.mutate()} busy={create.isPending}>Hold this slot</Button>
            )}
          </div>
        </div>

        <aside className="summary" aria-label={t('Booking summary')}>
          <dl>
            {service && <div><dt>{t('Service')}</dt><dd>{service.name} · {service.durationMinutes} min</dd></div>}
            <div><dt>{t('Chart')}</dt><dd className={chart ? '' : 'pending'}>{chart ? chart.label : t('Not chosen')}</dd></div>
            <div><dt>{t('Date')}</dt><dd className={date ? '' : 'pending'}>{date ? formatDate(`${date}T12:00:00Z`, { timeZone: 'UTC' }) : t('Not chosen')}</dd></div>
            <div><dt>{t('Time')}</dt><dd className={slot ? 'mono' : 'pending'}>{slot ? `${slot.start}–${slot.end} (${tz})` : t('Not chosen')}</dd></div>
          </dl>
          <p className="total"><span className="meta-u">{t('Total')}</span> <span className="price">{formatPaise(service ? service.pricePaise : cfg.sessionPricePaise, cfg.currency)}</span></p>
          {cfg.refundPolicy?.tiers?.length > 0 && (
            <details className="policy-d"><summary>{t('Refund policy')}</summary><ul className="policy">{refundLines(cfg.refundPolicy.tiers).map((l) => <li key={l}>{l}</li>)}</ul></details>
          )}
        </aside>
      </div>
    </div>
  );
}
