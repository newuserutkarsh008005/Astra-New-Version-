import { Link } from 'react-router-dom';
import { forwardRef, useEffect } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import './Chapters.css';

gsap.registerPlugin(ScrollTrigger);

/**
 * The five V3 chapters (Creation → Journey) as plain DOM over the 3D world.
 */
const Chapters = forwardRef(function Chapters(_, ref) {
  // Copy is scrubbed to scroll: it drifts in on its own depth plane, holds while
  // its scene is on screen, then drifts out as the camera moves on.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const ctx = gsap.context(() => {
      const secs = gsap.utils.toArray('.story .ch');
      secs.forEach((sec, i) => {
        const items = sec.querySelectorAll('.ch__copy > *');
        const tl = gsap.timeline({
          scrollTrigger: { trigger: sec, start: 'top bottom', end: 'bottom top', scrub: true },
        });
        if (i > 0) tl.fromTo(items, { autoAlpha: 0, y: 70 }, { autoAlpha: 1, y: 0, ease: 'power2.out', duration: 0.3, stagger: 0.04 });
        else tl.to({}, { duration: 0.3 });
        tl.to(items, { y: -20, ease: 'none', duration: 0.4 });
        if (i < secs.length - 1) tl.to(items, { autoAlpha: 0, y: -80, ease: 'power2.in', duration: 0.3, stagger: 0.03 });
      });
    }, ref);
    return () => ctx.revert();
  }, [ref]);

  return (
    <main id="main" ref={ref} className="story">
      <section id="creation" className="ch ch--creation" aria-labelledby="t-creation">
        <div className="ch__copy">
          <p className="ch__n">The Creation</p>
          <h1 id="t-creation" className="ch__title"><span className="sr-only">ASTRA. </span>Long before your story began, the universe was already keeping a place for you.</h1>
        </div>
        <p className="ch__cue" aria-hidden="true">Scroll</p>
      </section>

      <section id="light" className="ch ch--light" aria-labelledby="t-light">
        <div className="ch__copy">
          <p className="ch__n">First Light</p>
          <h2 id="t-light" className="ch__title">A thousand little lights, waking up together.</h2>
          <p className="ch__body">In clouds like the Tarantula Nebula, gas collapses and new suns ignite together, lighting the dust that made them.</p>
        </div>
      </section>

      <section id="order" className="ch ch--order" aria-labelledby="t-order">
        <div className="ch__copy">
          <p className="ch__n">The Celestial Order</p>
          <h2 id="t-order" className="ch__title">Every movement tells a quiet story.</h2>
          <p className="ch__body">Planets keep their gentle rhythm, stars keep their places. For thousands of years, people have looked up and found comfort in that order.</p>
        </div>
      </section>

      <section id="collide" className="ch ch--collide" aria-labelledby="t-collide">
        <div className="ch__copy">
          <p className="ch__n">Encounters</p>
          <h2 id="t-collide" className="ch__title">Even galaxies meet.</h2>
          <p className="ch__body">Galaxies drift too. Some pass close, some embrace, and every meeting leaves both a little changed.</p>
        </div>
      </section>

      <section id="human" className="ch ch--human" aria-labelledby="t-human">
        <div className="ch__copy">
          <p className="ch__n">The Human Connection</p>
          <h2 id="t-human" className="ch__title">Somewhere within this vast universe, there is your story.</h2>
          <p className="ch__body">The sky the moment you were born belongs only to you, and it has been waiting to be read.</p>
        </div>
      </section>

      <section id="kin" className="ch ch--kin" aria-labelledby="t-kin">
        <div className="ch__copy">
          <p className="ch__n">Kinship</p>
          <h2 id="t-kin" className="ch__title">We were born from clouds like this.</h2>
          <p className="ch__body">Rho Ophiuchi is the nearest stellar nursery to us. Our Sun was born in a cloud much like it.</p>
        </div>
      </section>

      <section id="guides" className="ch ch--guides" aria-labelledby="t-guides">
        <div className="ch__copy">
          <p className="ch__n">The Guides</p>
          <h2 id="t-guides" className="ch__title">Every journey deserves a guide.</h2>
          <p className="ch__body">Sit down, face to face over video, with a warm astrologer who reads your sky alongside you.</p>
        </div>
      </section>

      <section id="cycle" className="ch ch--cycle" aria-labelledby="t-cycle">
        <div className="ch__copy">
          <p className="ch__n">Cycles</p>
          <h2 id="t-cycle" className="ch__title">Endings feed beginnings.</h2>
          <p className="ch__body">A star near its end sheds its outer layers. That dust becomes material for new stars and new worlds.</p>
        </div>
      </section>

      <section id="change" className="ch ch--change" aria-labelledby="t-change">
        <div className="ch__copy">
          <p className="ch__n">Change</p>
          <h2 id="t-change" className="ch__title">Every shape carries its memories.</h2>
          <p className="ch__body">The Cartwheel Galaxy took its form from a collision long ago. What happens to us leaves its trace too.</p>
        </div>
      </section>

      <section id="journey" className="ch ch--journey" aria-labelledby="t-journey">
        <div className="ch__copy">
          <p className="ch__n">Your Journey</p>
          <h2 id="t-journey" className="ch__title">Your sky. Your story. Welcome home.</h2>
          <p className="ch__body">A gentle, personal way into astrology, with thoughtful technology and a caring human guide beside you.</p>
          <Link to="/home" className="ch__cta">Begin Your Journey</Link>
        </div>
        <p className="ch__credit">Deep-space photographs: Cosmic Cliffs, Tarantula Nebula, Pillars of Creation, Stephan&rsquo;s Quintet, protostar L1527, Rho Ophiuchi, NGC 346, Wolf-Rayet 124, Cartwheel Galaxy and Webb&rsquo;s First Deep Field by NASA, ESA, CSA, STScI (James Webb Space Telescope, CC BY 4.0). Sun by NASA/SDO; Saturn by NASA/JPL/Space Science Institute (Cassini); Helix Nebula, Andromeda and Whirlpool Galaxy by NASA, ESA and the Hubble Heritage Team; Moon by Gregory H. Revera (CC BY-SA 3.0); planet maps by Solar System Scope (CC BY 4.0).</p>
      </section>
    </main>
  );
});

export default Chapters;
