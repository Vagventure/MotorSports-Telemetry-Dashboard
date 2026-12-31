/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import { SPORTS, type Sport } from './sports';

/**
 * The four championships, one lane each. The vehicle drives in as its lane scrolls into view, and the lane
 * links to that sport's dashboard (the login check sends visitors to the login page first).
 */

function Lane({ series }: { series: Sport }) {
  const { user } = useAuth();
  const reduced = useReducedMotion();
  const ref = useRef<HTMLLIElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const smooth = useSpring(scrollYProgress, { stiffness: 90, damping: 24, mass: 0.6 });
  // In from the left, a slow roll while you read the lane, then away to the right.
  const x = useTransform(smooth, [0.05, 0.4, 0.66, 1], ['-115%', '0%', '0%', '60%']);

  return (
    <li ref={ref} className={`home-lane home-lane-${series.id}`} style={{ background: series.ground, '--lane': series.color } as React.CSSProperties}>
      <Link to={`/${series.id}`}>
        <span className="home-streaks" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className="home-lane-text">
          <span className="home-lane-name">{series.name}</span>
          <span className="home-lane-note">{series.note}</span>
        </span>
        <span className="home-lane-go">
          {user ? 'Open' : 'Sign in to open'}
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_forward
          </span>
        </span>
        <motion.span className="home-vehicle" style={{ width: series.scale, x: reduced ? 0 : x }}>
          <img src={series.image} width={series.width} height={series.height} alt="" loading="lazy" />
        </motion.span>
      </Link>
    </li>
  );
}

export default function SeriesLanes() {
  return (
    <section aria-labelledby="series-title">
      <div className="home-wrap home-section-head">
        <h2 id="series-title" className="home-h2">
          Four championships
        </h2>
        <p className="home-text">Each has its own dashboard, with its own standings, calendar and results.</p>
      </div>
      <ul className="home-lanes">
        {SPORTS.map((series) => (
          <React.Fragment key={series.id}>
            <Lane series={series} />
          </React.Fragment>
        ))}
      </ul>
    </section>
  );
}
