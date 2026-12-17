import { Link } from 'react-router-dom';
import { forwardRef } from 'react';
import './Chapters.css';

/**
 * The five V3 chapters (Creation → Journey) as plain DOM over the 3D world.
 */
const Chapters = forwardRef(function Chapters(_, ref) {
  return (
    <main id="main" ref={ref} className="story">
      <section id="creation" className="ch ch--creation" aria-labelledby="t-creation">
        <div className="ch__copy">
          <p className="ch__n">01 · The Creation</p>
          <h1 id="t-creation" className="ch__title"><span className="sr-only">ASTRA. </span>Before there was a story, there was the universe.</h1>
        </div>
        <p className="ch__cue" aria-hidden="true">Scroll</p>
      </section>

      <section id="order" className="ch ch--order" aria-labelledby="t-order">
        <div className="ch__copy">
          <p className="ch__n">02 · The Celestial Order</p>
          <h2 id="t-order" className="ch__title">Every movement tells a story.</h2>
          <p className="ch__body">Planets keep their rhythm, stars keep their places. For thousands of years, people have read meaning in that order.</p>
        </div>
      </section>

      <section id="human" className="ch ch--human" aria-labelledby="t-human">
        <div className="ch__copy">
          <p className="ch__n">03 · The Human Connection</p>
          <h2 id="t-human" className="ch__title">Somewhere within this vast universe, there is your story.</h2>
          <p className="ch__body">The sky at the moment you were born is yours alone.</p>
        </div>
      </section>

      <section id="guides" className="ch ch--guides" aria-labelledby="t-guides">
        <div className="ch__copy">
          <p className="ch__n">04 · The Guides</p>
          <h2 id="t-guides" className="ch__title">Every journey deserves a guide.</h2>
          <p className="ch__body">Speak one to one, by video, with an astrologer who reads your sky with you.</p>
        </div>
      </section>

      <section id="journey" className="ch ch--journey" aria-labelledby="t-journey">
        <div className="ch__copy">
          <p className="ch__n">05 · Your Journey</p>
          <h2 id="t-journey" className="ch__title">Your universe. Your story.</h2>
          <p className="ch__body">Discover a more personal perspective on astrology through technology and human guidance.</p>
          <Link to="/home" className="ch__cta">Begin Your Journey</Link>
        </div>
      </section>
    </main>
  );
});

export default Chapters;
