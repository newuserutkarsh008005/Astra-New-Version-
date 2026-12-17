import { useMemo, useState } from 'react';
import { formatDate } from '../lib/time.js';
import { monthGrid, monthLabel, monthOf, shiftMonth } from '../lib/booking.js';
import { Icon } from '../ui/Icon.jsx';
import { useT } from '../i18n/LangProvider.jsx';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Month calendar plus slot list over `open` (Map date -> slots), same markup and styles as the booking flow. */
export default function SlotPicker({ open, win, tz, value, onChange, exclude }) {
  const { t } = useT();
  const first = useMemo(() => (open.size ? [...open.keys()].sort()[0] : win.from), [open, win.from]);
  const [month, setMonth] = useState(monthOf(first));
  const [date, setDate] = useState(null);
  const cells = monthGrid(month);
  const slots = (open.get(date) ?? []).filter((s) => s.startsAt !== exclude);
  return (
    <div className="slot-picker">
      <div className="month">
        <div className="month-head">
          <button type="button" className="icon-btn" aria-label={t('Previous month')} disabled={month <= monthOf(win.from)} onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="l" /></button>
          <b aria-live="polite">{monthLabel(month)}</b>
          <button type="button" className="icon-btn" aria-label={t('Next month')} disabled={month >= monthOf(win.to)} onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="r" /></button>
        </div>
        <div className="grid7">
          {WEEKDAYS.map((w) => <span key={w} className="wd" aria-hidden="true">{t(w)}</span>)}
          {cells.map((d, i) => {
            if (!d) return <span key={`p${i}`} aria-hidden="true" />;
            const n = (open.get(d) ?? []).filter((s) => s.startsAt !== exclude).length;
            return (
              <button key={d} type="button" className={`day${d === win.today ? ' today' : ''}`} disabled={!n} aria-pressed={date === d}
                aria-label={`${formatDate(`${d}T12:00:00Z`, { timeZone: 'UTC' })}, ${n ? t('{n} open', { n }) : t('no open slots')}`}
                onClick={() => { setDate(d); onChange(null); }}>
                {Number(d.slice(8))}{n > 0 && <span className="cnt">{n}</span>}
              </button>
            );
          })}
        </div>
      </div>
      {date && (
        <div className="slots" role="radiogroup" aria-label={`Times on ${formatDate(`${date}T12:00:00Z`, { timeZone: 'UTC' })} (${tz})`}>
          {slots.map((s) => (
            <button key={s.startsAt} type="button" role="radio" aria-checked={value?.startsAt === s.startsAt} className="slot" onClick={() => onChange(s)}>
              <span className="tm">{s.start}</span> <span className="meta">{t('to')} {s.end}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
