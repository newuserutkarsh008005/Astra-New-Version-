import { useEffect, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { chapterAt } from './rig.js';
import { scroll } from './scroll.js';

gsap.registerPlugin(ScrollTrigger);

/**
 * Lenis smooth scroll synced to the GSAP ticker, and one ScrollTrigger spanning
 * the whole story that writes normalised progress into the shared scroll store.
 * Native scroll is kept (no pinning, no hijacking); reduced motion skips Lenis.
 * Returns the active chapter index for the interface.
 */
export function useSmoothScroll(rootRef, starts, reducedMotion) {
  const [chapter, setChapter] = useState(0);

  useEffect(() => {
    let lenis = null;
    let tick = null;
    if (!reducedMotion) {
      lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 0.9 });
      lenis.on('scroll', ScrollTrigger.update);
      tick = (time) => lenis.raf(time * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);
      scroll.lenis = lenis;
    }
    const st = ScrollTrigger.create({
      trigger: rootRef.current,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => {
        scroll.progress = self.progress;
        setChapter(chapterAt(self.progress, starts));
      },
    });
    scroll.progress = st.progress;
    setChapter(chapterAt(st.progress, starts));
    return () => {
      st.kill();
      if (tick) gsap.ticker.remove(tick);
      lenis?.destroy();
      scroll.lenis = null;
    };
  }, [rootRef, starts, reducedMotion]);

  return chapter;
}
