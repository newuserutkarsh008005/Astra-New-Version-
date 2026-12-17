/** Shared, mutable scroll state read inside the render loop (no React re-renders per frame). */
export const scroll = { progress: 0, lenis: null };

/** Scrolls to a chapter section, smoothly through Lenis when it is running. */
export function scrollToId(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (scroll.lenis) scroll.lenis.scrollTo(el, { duration: 1.6 });
  else el.scrollIntoView({ behavior: 'auto' });
}
