import { statusMeta } from './status.js';

export default function StatusBadge({ status, label, tone }) {
  const m = statusMeta(status);
  return <span className={`badge badge--${tone ?? m.tone}`}>{label ?? m.label}</span>;
}
