import { useEffect, useRef, useState } from 'react';
import { Session } from '../play/session';
import { useScreen } from '../play/store';
import { createBar } from '../scene';
import type { Bar } from '../scene/types';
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
  const [session, setSession] = useState<Session | null>(null);
  const [bar, setBar] = useState<Bar | null>(null);
  const stage = useScreen((screen) => screen.stage);
  const peeking = useScreen((screen) => screen.peeking !== null);

  useEffect(() => {
    if (!host.current) return;
    const made = createBar(host.current);
    const joined = new Session(made);
    setBar(made);
    setSession(joined);
    if (scripted) Object.assign(window, { animalSpirits: { session: joined, screen: useScreen } });
    void made.ready.then(() => {
      useScreen.getState().set({ stage: 'lobby' });
      return joined.warmUp();
    }).catch(() => useScreen.getState().set({ stage: 'error', problem: 'The bar would not open. Check your connection, then reload the page.' }));
    return () => {
      joined.dispose();
      made.dispose();
    };
  }, []);

  return (
    <main className={`app stage-${stage}`}>
      <div className="bar" ref={host} data-quality={scripted ? 'full' : undefined} />
      {stage === 'loading' && <p className="opening">Opening the bar…</p>}
      {stage === 'lobby' && <Lobby bar={bar} />}
      {stage === 'pick' && session && <Pick session={session} />}
      {stage === 'seating' && <Seating />}
      {stage === 'playing' && session && (
        <>
          <Hud />
          {!peeking && <Moves session={session} />}
          <Peek />
        </>
      )}
      {stage === 'over' && session && <Over session={session} />}
      {stage === 'error' && session && <Problem session={session} />}
      {stage !== 'loading' && bar && <Tape bar={bar} />}
    </main>
  );
}
