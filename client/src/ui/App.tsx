import { useEffect, useRef, useState } from 'react';
import { type Opening, openBar } from '../play/open';
import type { Session } from '../play/session';
import { useScreen } from '../play/store';
import type { Animal, Bar } from '../scene/types';
import { Lobby, Pick, Problem, Seating } from './Lobby';
import { Hud } from './Hud';
import { Moves } from './Moves';
import { Over } from './Over';
import { Peek } from './Peek';
import { Tape } from './Tape';

/** `?script` lets our test and film recorder press the same buttons a person would, at full detail. */
const scripted = new URLSearchParams(location.search).has('script');

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const opening = useRef<Opening | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [bar, setBar] = useState<Bar | null>(null);
  const stage = useScreen((screen) => screen.stage);
  const open = useScreen((screen) => screen.bar);
  const peeking = useScreen((screen) => screen.peeking !== null);

  useEffect(() => {
    if (!host.current) return;
    const made = openBar(host.current);
    opening.current = made;
    made.bar.then(setBar, () => undefined);
    made.session.then((joined) => {
      setSession(joined);
      if (scripted) Object.assign(window, { animalSpirits: { session: joined, screen: useScreen } });
      void joined.warmUp();
    }, () => undefined);
    return () => made.close();
  }, []);

  // While you choose an animal, your key gets its devnet SOL, so sitting down has less to wait for.
  useEffect(() => {
    if (stage === 'pick') session?.prepare();
  }, [stage, session]);

  const sit = (animal: Animal): void => {
    useScreen.getState().set({ stage: 'seating', step: 'Finding you a chair' });
    opening.current?.session.then((joined) => joined.takeSeat(animal), () => undefined);
  };

  return (
    <main className={`app stage-${stage}`}>
      <div className="bar" ref={host} data-open={open === 'open'} data-quality={scripted ? 'full' : undefined} />
      {stage === 'lobby' && <Lobby bar={bar} />}
      {stage === 'pick' && <Pick sit={sit} />}
      {stage === 'seating' && <Seating />}
      {stage === 'playing' && session && (
        <>
          <Hud />
          {!peeking && <Moves session={session} />}
          <Peek />
        </>
      )}
      {stage === 'over' && session && <Over session={session} />}
      {stage === 'error' && <Problem session={session} />}
      <Tape bar={bar} />
    </main>
  );
}
