import { useEffect, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { chapterAt } from './rig.js';
import { scroll } from './scroll.js';

gsap.registerPlugin(ScrollTrigger);

/**
 * Native scroll (no smoothing layer, so input never lags) with one ScrollTrigger
 * spanning the whole story that writes normalised progress into the shared
 * scroll store. Returns the active chapter index for the interface.
 */
export function useSmoothScroll(rootRef, starts, reducedMotion) {
  const [chapter, setChapter] = useState(0);

  useEffect(() => {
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
    };
  }, [rootRef, starts, reducedMotion]);

  return chapter;
}
