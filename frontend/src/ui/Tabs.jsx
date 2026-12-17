import { useId, useRef } from 'react';
import { useT } from '../i18n/LangProvider.jsx';

/** WAI-ARIA tabs with arrow/Home/End keys. Controlled: value + onChange. */
export default function Tabs({ tabs, value, onChange, label }) {
  const id = useId();
  const { tx } = useT();
  const refs = useRef([]);
  const idx = Math.max(0, tabs.findIndex((t) => t.value === value));
  const move = (to) => {
    const n = (to + tabs.length) % tabs.length;
    onChange(tabs[n].value);
    refs.current[n]?.focus();
  };
  const onKey = (e) => {
    if (e.key === 'ArrowRight') move(idx + 1);
    else if (e.key === 'ArrowLeft') move(idx - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(tabs.length - 1);
    else return;
    e.preventDefault();
  };
  return (
    <div className="tabs">
      <div role="tablist" aria-label={tx(label)} className="tabs__list" onKeyDown={onKey}>
        {tabs.map((t, i) => (
          <button
            key={t.value}
            ref={(el) => (refs.current[i] = el)}
            role="tab"
            type="button"
            id={`${id}-t-${t.value}`}
            aria-selected={i === idx}
            aria-controls={`${id}-p-${t.value}`}
            tabIndex={i === idx ? 0 : -1}
            className="tabs__tab"
            onClick={() => onChange(t.value)}
          >
            {tx(t.label)}
            {t.count != null && <span className="tabs__count">{t.count}</span>}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div key={t.value} role="tabpanel" id={`${id}-p-${t.value}`} aria-labelledby={`${id}-t-${t.value}`} hidden={i !== idx} tabIndex={0} className="tabs__panel">
          {i === idx && t.content}
        </div>
      ))}
    </div>
  );
}
