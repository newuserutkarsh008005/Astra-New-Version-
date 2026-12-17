export const Skeleton = ({ w = '100%', h = '1rem', r, className = '' }) => (
  <span className={`skeleton ${className}`} style={{ width: w, height: h, borderRadius: r }} aria-hidden="true" />
);

export function PageLoader({ label = 'Loading' }) {
  return (
    <div className="page-loader" role="status">
      <span className="page-loader__orbit" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
