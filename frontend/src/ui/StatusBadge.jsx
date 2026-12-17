import { useT } from '../i18n/LangProvider.jsx';
import { statusMeta } from './status.js';

export default function StatusBadge({ status, label, tone }) {
  const m = statusMeta(status);
  const { tx } = useT();
  return <span className={`badge badge--${tone ?? m.tone}`}>{tx(label ?? m.label)}</span>;
}
