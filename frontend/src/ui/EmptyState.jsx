import { useT } from '../i18n/LangProvider.jsx';

/** Honest empty state: says what is missing and offers the one real next action. */
export default function EmptyState({ title, children, action, as = "h2" }) {
  const { tx } = useT();
  title = tx(title); children = tx(children);
  return (
    <div className="state state--empty">
      <svg className="state__sigil" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" /><circle cx="24" cy="24" r="11" /><circle cx="24" cy="24" r="2.5" className="fill" /></svg>
      {as === "h1" ? <h1 className="state__title">{title}</h1> : <h2 className="state__title">{title}</h2>}
      {children && <div className="state__body">{children}</div>}
      {action && <div className="state__action">{action}</div>}
    </div>
  );
}
