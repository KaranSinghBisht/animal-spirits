import { useEffect, useState } from 'react';
import { mustCall, NONE } from '../chain/state';
import { tableNow } from '../chain/time';
import type { Session } from '../play/session';
import { useScreen } from '../play/store';
import { ANIMAL_NAME, ASSET_NAME, assetAt, claim } from '../play/words';

export function Moves({ session }: { session: Session }) {
  const { yourMove, table, hand, selected, sending, leaning, animals, problem, alive } = useScreen();
  if (!alive[0]) return <p className="hint">You’re out. The rest of the game is playing at triple speed.</p>;
  if (!yourMove || !table || !hand) return problem ? <p className="hint bad">{problem}</p> : null;
  const asset = assetAt(table.asset);
  const last = table.lastSeat;
  const forced = mustCall(table);
  const lying = selected.some((card) => hand.cards[card] !== table.asset && hand.cards[card] !== 4);
  const rival = animals[last];
  return (
    <section className="moves">
      <p className={`hint ${problem ? 'bad' : ''}`}>{problem ?? advice({ forced, picked: selected.length, lying, asset: ASSET_NAME[asset], rival: last !== NONE && rival ? ANIMAL_NAME[rival] : null, claimed: claim(table.lastCount, asset) })}</p>
      <Clock until={table.nextAt} />
      <Keys session={session} asset={table.asset} cards={hand.cards} left={hand.left} selected={selected} />
      <div className="row">
        {!forced && (
          <button className="plate" disabled={!selected.length || sending || leaning} onClick={() => void session.play()}>
            {selected.length ? `Say “${claim(selected.length, asset)}”` : 'Pick a card or two'}
          </button>
        )}
        {last !== NONE && rival && (
          <button className="call" disabled={sending || leaning} onClick={() => void session.call()}>Call the {ANIMAL_NAME[rival]} a liar</button>
        )}
      </div>
    </section>
  );
}

interface KeysProps { session: Session; asset: number; cards: number[]; left: number; selected: number[] }

/** The cards are drawn in 3D, so these buttons stand in for them: for the keyboard, where 1 to 5 also work, and for screen readers. */
function Keys({ session, asset, cards, left, selected }: KeysProps) {
  const held = [0, 1, 2, 3, 4].filter((card) => (left >> card) & 1);
  const row = held.join('');
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const card = row[Number(event.key) - 1];
      if (card && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) session.toggle(Number(card));
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [session, row]);
  return (
    <div className="keys" role="group" aria-label="Your cards">
      {held.map((card) => (
        <button key={card} aria-pressed={selected.includes(card)} onClick={() => session.toggle(card)}>
          {ASSET_NAME[assetAt(cards[card] ?? 0)]}{cards[card] === asset || cards[card] === 4 ? '' : ', a lie'}
        </button>
      ))}
    </div>
  );
}

const WARN_SECONDS = 20;

/** The table waits a minute, then plays your first card for you. */
function Clock({ until }: { until: number }) {
  const [left, setLeft] = useState(Infinity);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil(until - tableNow())));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [until]);
  return left > WARN_SECONDS ? null : <p className="hint bad">The table plays for you in {left} seconds.</p>;
}

type Turn = { forced: boolean; picked: number; lying: boolean; asset: string; rival: string | null; claimed: string };

/** Says what the choice is and what happens if it goes wrong, so a first game needs no manual. */
function advice({ forced, picked, lying, asset, rival, claimed }: Turn): string {
  if (forced) return 'You can’t play any more cards this round, so you have to call.';
  if (picked) return lying ? 'That’s a lie. If you’re called, your phone rings.' : 'That’s the truth. Whoever calls you gets the phone.';
  if (rival) return `The ${rival} said ${claimed}. Believe it and play your own, or call it a liar.`;
  return `Your turn. Pick one or two cards to play as ${asset}. Glowing cards are honest, the others are a lie.`;
}
