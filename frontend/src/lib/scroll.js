/** Shared, mutable scroll state read inside the render loop (no React re-renders per frame). */
export const scroll = { progress: 0 };

/** Scrolls to a chapter section, smoothly unless reduced motion is requested. */
export function scrollToId(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
}
