import { useState } from 'react';
import { explorerUrl } from '../chain/txlog';
import type { Session } from '../play/session';
import { useScreen } from '../play/store';
import { ANIMAL_NAME, HAT_NAME } from '../play/words';
import { DealCheck } from './DealCheck';

export function Over({ session }: { session: Session }) {
  const { table, animals, payout, payoutTx } = useScreen();
  const [checking, setChecking] = useState(false);
  if (!table) return null;
  const won = table.winner === 0;
  const winner = animals[table.winner];
  const mine = table.out[0] || 9;
  const hats = animals.filter((_, seat) => seat > 0 && (table.out[seat] ?? 0) > 0 && (table.out[seat] ?? 0) < mine);
  return (
    <section className="over">
      <h2>{won ? 'Last animal sitting' : winner ? `The ${ANIMAL_NAME[winner]} takes it` : 'Closing time'}</h2>
      <p className="lede">{won ? 'Four SOL cards, four Bitcoin, four Ether, four gold and four cash.' : 'Your five cards went with the pot.'}</p>
      {hats.length > 0 && <p>You outlasted {hats.length === 1 ? 'one animal' : `${hats.length} animals`} and keep: {hats.map((animal) => HAT_NAME[animal]).join(', ')}.</p>}
      <Payout session={session} state={payout} won={won} signature={payoutTx} />
      <div className="row">
        <button className="plate" onClick={() => session.again()} disabled={payout === 'paying' || payout === 'failed'}>Deal me in again</button>
        <button className="quiet" onClick={() => setChecking((open) => !open)} aria-expanded={checking}>Check the deal</button>
      </div>
      {checking && <DealCheck table={table} judge={session.judge} />}
    </section>
  );
}

interface PayoutProps { session: Session; state: string; won: boolean; signature: string | null }

function Payout({ session, state, won, signature }: PayoutProps) {
  if (state === 'paying') return <p className="small" role="status">{won ? 'The vault is paying you on Solana…' : 'Writing the result to Solana…'}</p>;
  if (state === 'failed') return <p className="small">Solana didn’t answer. <button className="link" onClick={() => void session.retryPayout()}>Try again</button></p>;
  if (!signature) return null;
  return (
    <p className="small">
      {won ? 'All twenty cards paid from the vault, as tokens. ' : 'The result is on Solana. '}
      <a href={explorerUrl(signature)} target="_blank" rel="noreferrer">See the transaction</a>
    </p>
  );
}
