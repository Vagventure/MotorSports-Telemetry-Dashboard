/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { Game, HomeData } from './homeData';
import { sportOf } from './sports';

/**
 * Call the podium: pick three from the real grid, then see who really finished there.
 *
 * In F1 the rival is the prediction model, with the chances it gave before the race. MotoGP and Formula E have no model,
 * so the rival is the grid itself: the three who start in front. GT3 is missing because its data has no starting grid.
 */

type GameId = keyof HomeData['games'];

const RIVALS: Record<GameId, { name: string; text: (game: Game) => string }> = {
  f1: {
    name: 'Model',
    text: (g) => `Your rival is a model trained only on earlier races. Its three favourites have been right ${g.hits} times out of ${g.picks}.`,
  },
  motogp: {
    name: 'Front row',
    text: (g) => `Your rival is the front row. This season the first three on the grid took ${g.hits} of ${g.picks} podium places.`,
  },
  formulae: {
    name: 'Top of the grid',
    text: (g) => `Your rival is the top of the grid. This season the first three took only ${g.hits} of ${g.picks} podium places.`,
  },
};
const IDS: GameId[] = ['f1', 'motogp', 'formulae'];

export default function PodiumGame({ games, start }: { games: HomeData['games']; start: string }) {
  const [chosen, setChosen] = useState<GameId | null>(null);
  // Until a sport is picked here, follow the one picked at the top of the page
  const id = chosen ?? IDS.find((known) => known === start) ?? 'motogp';

  return (
    <section className="home-wrap home-podium" aria-labelledby="podium-title">
      <Play
        key={id}
        id={id}
        game={games[id]}
        tabs={
          <div className="home-game-tabs" role="group" aria-label="Sport">
            {IDS.map((sport) => (
              <button
                key={sport}
                type="button"
                aria-pressed={sport === id}
                style={{ '--accent': sportOf(sport).color } as React.CSSProperties}
                onClick={() => setChosen(sport)}
              >
                {sportOf(sport).short}
              </button>
            ))}
          </div>
        }
      />
    </section>
  );
}

const Play: React.FC<{ id: GameId; game: Game; tabs: React.ReactNode }> = ({ id, game, tabs }) => {
  const [round, setRound] = useState(game.list[game.list.length - 1].round);
  const [picks, setPicks] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ you: 0, rival: 0, races: 0 });
  const [played, setPlayed] = useState<number[]>([]); // a race counts once, however often it is opened

  const rival = RIVALS[id];
  const race = game.list.find((r) => r.round === round)!;
  const right = (codes: string[]) => codes.filter((code) => race.real.includes(code)).length;
  const rivalPicks = race.field.slice(0, 3).map((entry) => entry.code);
  const missing = 3 - picks.length;

  const open = (next: number) => {
    setRound(next);
    setPicks([]);
    setRevealed(false);
  };

  const toggle = (code: string) => {
    if (revealed) return;
    setPicks((now) => (now.includes(code) ? now.filter((c) => c !== code) : now.length < 3 ? [...now, code] : now));
  };

  const reveal = () => {
    setRevealed(true);
    if (played.includes(round)) return;
    setPlayed((now) => [...now, round]);
    setScore((now) => ({ you: now.you + right(picks), rival: now.rival + right(rivalPicks), races: now.races + 1 }));
  };

  const index = game.list.indexOf(race);
  const next = game.list[(index + game.list.length - 1) % game.list.length];

  return (
    <>
      <div className="home-podium-copy">
        <h2 id="podium-title" className="home-h2">
          Call the podium
        </h2>
        <p className="home-text">Pick three from the real grid, then see who really stood there.</p>
        {tabs}
        <p className="home-text">{rival.text(game)}</p>

        <div className="home-score" aria-live="polite">
          <p>
            <strong>{score.you}</strong> You
          </p>
          <p>
            <strong>{score.rival}</strong> {rival.name}
          </p>
          <span>{score.races === 0 ? 'No races played yet' : `Correct picks over ${score.races} ${score.races === 1 ? 'race' : 'races'}`}</span>
        </div>
      </div>

      <div className="home-podium-play">
        <label className="home-select">
          <span>Race</span>
          <select value={round} onChange={(e) => open(Number(e.target.value))}>
            {game.list.map((r) => (
              <option key={r.round} value={r.round}>
                {r.event} 2026
              </option>
            ))}
          </select>
        </label>

        <ul className={`home-chances ${id === 'f1' ? '' : 'is-grid'} ${revealed ? 'is-revealed' : ''}`} key={round}>
          {race.field.map(({ code, percent, grid }, i) => {
            const place = race.real.indexOf(code) + 1;
            const picked = picks.includes(code);
            const color = game.colors[code] ?? '#9AA0AE';
            return (
              <li key={code} className={revealed && place ? 'is-podium' : ''}>
                <button type="button" aria-pressed={picked} disabled={revealed} onClick={() => toggle(code)}>
                  <span className="home-pick" aria-hidden="true">
                    {picked && <span className="material-symbols-outlined">check</span>}
                  </span>
                  <span className="home-chance-code">
                    {percent == null && <i style={{ background: color }} />}
                    {code}
                  </span>
                  <span className="home-chance-grid">{grid ? `Starts P${grid}` : ''}</span>
                  {percent != null && (
                    <>
                      <span className="home-chance-track">
                        <i style={{ '--share': Math.max(percent, 1) / 100, background: color, animationDelay: `${i * 60}ms` } as React.CSSProperties} />
                      </span>
                      <span className="home-chance-value">{percent < 1 ? '<1' : percent}%</span>
                    </>
                  )}
                  <span className="home-chance-place">{revealed && place ? `Finished P${place}` : ''}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="home-podium-actions">
          {revealed ? (
            <>
              <p role="status">
                You got {right(picks)} of 3. The {rival.name.toLowerCase()} got {right(rivalPicks)}.
              </p>
              <button type="button" className="home-button" onClick={() => open(next.round)}>
                Play {next.event}
              </button>
            </>
          ) : (
            <button type="button" className="home-button" disabled={missing > 0} onClick={reveal}>
              {missing > 0 ? `Pick ${missing} ${missing === 3 ? (id === 'motogp' ? 'riders' : 'drivers') : 'more'}` : 'Show the real podium'}
            </button>
          )}
        </div>
      </div>
    </>
  );
};
