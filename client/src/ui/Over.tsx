import { useState } from 'react';
import { friendsAt, type TableState } from '../chain/state';
import type { Session } from '../play/session';
import { useScreen } from '../play/store';
import { ANIMAL_NAME, HAT_NAME } from '../play/words';
import type { Animal } from '../scene/types';
import { DealCheck } from './DealCheck';
import { WinCard } from './WinCard';

export function Over({ session }: { session: Session }) {
  const { table, animals } = useScreen();
  const [checking, setChecking] = useState(false);
  if (!table) return null;
  const won = table.winner === 0;
  const mine = table.out[0] || 9;
  const beaten = animals.filter((_, seat) => seat > 0 && (table.out[seat] ?? 0) > 0 && (table.out[seat] ?? 0) < mine);
  const friends = friendsAt(table).length;
  return (
    <section className="over">
      <h2>{headline(table, animals)}</h2>
      <p className="lede">{beaten.length ? `You outlasted ${beaten.length === 1 ? 'one animal' : `${beaten.length} animals`} and keep: ${beaten.map((animal) => HAT_NAME[animal]).join(', ')}.` : 'First one out. No hats this time.'}</p>
      <Hats session={session} />
      <div className="row">
        {friends > 0 && <button className="plate" onClick={() => void session.rematch()}>Same table again</button>}
        <button className={friends > 0 ? 'quiet' : 'plate'} onClick={() => session.again('house')}>{friends > 0 ? 'Play the house' : 'Deal me in again'}</button>
        {friends === 0 && <button className="quiet" onClick={() => session.again('friends')}>Play with friends</button>}
        <button className="quiet" onClick={() => setChecking((open) => !open)} aria-expanded={checking}>Check the deal</button>
      </div>
      {won && !checking && <WinCard win={{ me: animals[0] as Animal, beaten, friends, rounds: table.round }} />}
      {checking && <DealCheck table={table} judge={session.judge} />}
    </section>
  );
}

function headline(table: TableState, animals: Animal[]): string {
  const winner = animals[table.winner];
  if (table.winner === 0) return 'Last animal sitting';
  if (!winner) return 'Closing time';
  return table.people[table.winner] ? `Your friend, the ${ANIMAL_NAME[winner]}, takes it` : `The ${ANIMAL_NAME[winner]} takes it`;
}

function Hats({ session }: { session: Session }) {
  const { hats, record } = useScreen();
  if (hats === 'collecting') return <p className="small" role="status">Writing it down…</p>;
  if (hats === 'failed') return <p className="small">The rollup didn’t write this game down. <button className="link" onClick={() => void session.collect()}>Try again</button></p>;
  if (hats === 'gone') return <p className="small">This table closed before your hats could be picked up. Tables stay for five minutes after a game.</p>;
  if (!record) return null;
  return <p className="small">{record.games === 1 ? 'Your first game' : `${record.games} games so far`}, {record.wins === 1 ? '1 win' : `${record.wins} wins`}.</p>;
}
