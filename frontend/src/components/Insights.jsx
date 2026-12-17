import { groupInsights } from '../lib/intelligence.js';
import { useT } from '../i18n/LangProvider.jsx';

export default function Insights({ items }) {
  const { t } = useT();
  const groups = groupInsights(items);
  if (!groups.length) return null;
  return (
    <div className="insights">
      {groups.map((g) => (
        <div key={g.key}><h4>{t(g.label)}</h4><ul>{g.items.map((i) => <li key={i.id}>{i.content}</li>)}</ul></div>
      ))}
    </div>
  );
}
