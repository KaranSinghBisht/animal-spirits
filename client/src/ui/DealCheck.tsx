import { useMemo } from 'react';
import { realSeat, type TableState } from '../chain/state';
import { fatalCall, handOf, seedOf } from '../chain/verify';
import type { Verdict } from '../chain/witness';
import { useScreen } from '../play/store';
import { ANIMAL_NAME, assetAt } from '../play/words';

/** Compares the finished game with the notes this browser kept, then shows every hand from the published seed. */
export function DealCheck({ table, judge }: { table: TableState; judge(end: TableState): Verdict }) {
  const animals = useScreen((screen) => screen.animals);
  const { verdict, seed } = useMemo(() => ({ verdict: judge(table), seed: seedOf(table.vrf, table.salts) }), [table, judge]);
  const rounds = Array.from({ length: table.round }, (_, index) => index + 1);
  return (
    <div className="deal">
      <p>During the game your browser kept its own notes. Now the shuffle is public, so it can compare:</p>
      <ul>{lines(verdict).map(([good, line]) => <li key={line}><strong>{good === null ? 'Not seen.' : good ? 'Matches.' : 'Does not match.'}</strong> {line}</li>)}</ul>
      <table>
        <thead><tr><th>Round</th>{animals.map((animal, seat) => <th key={animal}>{seat ? ANIMAL_NAME[animal] : 'You'}</th>)}</tr></thead>
        <tbody>
          {rounds.map((round) => (
            <tr key={round}><td>{round}</td>{animals.map((animal, seat) => <td key={animal}>{handOf(seed, round, realSeat(table, seat)).map(assetAt).join(' ')}</td>)}</tr>
          ))}
          <tr><td>The floor opens</td>{animals.map((animal, seat) => <td key={animal}>phone {fatalCall(seed, realSeat(table, seat))} of 3</td>)}</tr>
        </tbody>
      </table>
      <p className="small">Animals already out were not dealt in; their columns show what the deck would have given them.</p>
    </div>
  );
}

function lines({ fingerprint, salt, hands, wrong }: Verdict): [boolean | null, string][] {
  return [
    [fingerprint, 'The shuffle’s fingerprint, published before the first card.'],
    [salt, 'The random number your browser added to the shuffle.'],
    [hands === 0 ? null : wrong.length === 0, hands === 1 ? 'The hand you were dealt.' : `The ${hands || ''} hands you were dealt.`.replace('  ', ' ')],
  ];
}
