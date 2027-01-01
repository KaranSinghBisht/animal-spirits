import { useState } from 'react';
import { NETWORK, NETWORKS } from '../chain/config';
import type { Session } from '../play/session';
import { type Company, useScreen } from '../play/store';
import { ANIMAL_LINE, ANIMAL_NAME, ANIMAL_TELL } from '../play/words';
import { ANIMALS, type Animal, type Bar } from '../scene/types';

/** Screens with space for the rules next to the picture show them from the start. */
const ROOMY = '(min-width: 821px) and (min-height: 620px)';
const ORDER: Animal[] = ['crab', 'bear', 'bull', 'swan'];

export function Lobby({ bar }: { bar: Bar | null }) {
  const [rules, setRules] = useState(() => matchMedia(ROOMY).matches);
  const enter = (company: Company) => {
    bar?.setSound(useScreen.getState().sound);
    useScreen.getState().set({ stage: 'pick', company });
  };
  return (
    <section className="lobby">
      <h1>Animal Spirits</h1>
      <p className="lede">A card game about lying. Get away with yours, catch theirs, and be the last animal sitting.</p>
      <div className="row">
        <button className="plate" onClick={() => enter('house')}>Take a seat</button>
        <button className="quiet" onClick={() => enter('friends')}>Play with friends</button>
        <button className="quiet" onClick={() => setRules((open) => !open)} aria-expanded={rules}>How to play</button>
      </div>
      <p className="small">Free. No wallet, no sign-up. The cards are on MagicBlock’s private rollup, on {NETWORKS[NETWORK].called}.</p>
      {rules && <Rules />}
      <Opening />
    </section>
  );
}

/** A thin line along the bottom that fills as the 3D bar arrives. */
function Opening() {
  const { bar, opened } = useScreen();
  if (bar !== 'opening') return null;
  return <div className="opening" role="progressbar" aria-label="Opening the bar" aria-valuenow={Math.round(opened * 100)} style={{ scale: `${Math.max(0.03, opened)} 1` }} />;
}

function Rules() {
  return (
    <ol className="rules">
      <li>Each round the table asks for one card, like <b>Bitcoin</b>: whichever price just moved most, never twice running. On your turn, put one or two cards face down and say that’s what they are. <b>You can lie.</b> Cash counts as anything.</li>
      <li>The next animal plays on, or <b>calls you a liar</b>. On a call, the cards are turned over.</li>
      <li>If it was a lie, the liar has to <b>answer the phone</b>. If it was true, the caller does. One time in three the floor opens and that animal is out. Each phone makes its next one riskier.</li>
      <li>The <b>last animal sitting</b> wins, and you keep the hat of everyone you outlasted.</li>
    </ol>
  );
}

const TITLE: Record<Company, string> = { house: 'Who are you tonight?', friends: 'Who are you tonight?', invited: 'Your friend saved you a chair. Who are you?' };

export function Pick({ sit, back }: { sit(animal: Animal): void; back(): void }) {
  const { company, invite } = useScreen();
  const taken = (animal: Animal): boolean => invite !== null && invite.people[invite.animals.indexOf(ANIMALS.indexOf(animal))] !== null;
  return (
    <section className="pick">
      <h2>{TITLE[company]}</h2>
      <div className="animals">
        {ORDER.map((animal) => (
          <button key={animal} className="animal" onClick={() => sit(animal)} disabled={taken(animal)}>
            <strong>{ANIMAL_NAME[animal]}</strong>
            <span>{taken(animal) ? 'A friend is already playing this one.' : ANIMAL_LINE[animal]}</span>
          </button>
        ))}
      </div>
      <p className="small">
        {company === 'house' ? 'The other three are played by the program.' : 'The program plays every animal your friends don’t take.'} Watch them: when one lies it often gives itself away.
        The Bear {ANIMAL_TELL.bear}, the Bull {ANIMAL_TELL.bull}, the Swan {ANIMAL_TELL.swan}, the Crab {ANIMAL_TELL.crab}.
        Want to cheat? Click or tap a rival’s cards during the game.
      </p>
      <button className="link" onClick={back}>Back to the front page</button>
    </section>
  );
}

export function Seating({ session }: { session: Session | null }) {
  const { bar, opened, step } = useScreen();
  return (
    <>
      <p className="caption" role="status">{bar === 'opening' ? `Opening the bar, ${Math.round(opened * 100)}%` : step}…</p>
      {session && bar === 'open' && <button className="quiet leave" onClick={() => session.home()}>Leave</button>}
    </>
  );
}

export function Problem({ session }: { session: Session | null }) {
  const { problem, bar } = useScreen();
  const stuck = bar === 'shut' || !session;
  return (
    <section className="pick">
      <h2>That didn’t work</h2>
      <p className="lede">{problem}</p>
      <div className="row">
        <button className="plate" onClick={() => (stuck ? location.reload() : void session.retry())}>{stuck ? 'Reload the page' : 'Try again'}</button>
        {!stuck && <button className="quiet" onClick={() => session.home()}>Back to the front page</button>}
      </div>
    </section>
  );
}
