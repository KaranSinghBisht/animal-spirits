import { useScreen } from '../play/store';
import { ANIMAL_NAME, ASSET_NAME, assetAt } from '../play/words';

const CALLS = 3;
const TICKERS = ['SOL', 'BTC', 'ETH', 'GOLD'];

export function Hud() {
  const { asset, table, caption, peeking } = useScreen();
  const moves = table?.moves ?? [];
  const moved = asset !== null && (moves[asset] ?? 0) !== 0;
  return (
    <>
      <header className="wanted">
        {asset !== null && (
          <>
            <span>{moved ? 'The market picked' : 'The table wants'}</span>
            <strong key={table?.round}>{ASSET_NAME[assetAt(asset)]}</strong>
            <Movers asset={asset} moves={moves} />
          </>
        )}
      </header>
      <Seats />
      {peeking === null && <p className="caption" key={caption} aria-hidden>{caption}</p>}
    </>
  );
}

/** Live Pyth prices, read on the rollup: what moved since the last round, or since the table opened. The biggest mover gets called, but never twice running. */
function Movers({ asset, moves }: { asset: number; moves: number[] }) {
  if (moves.every((move) => move === 0)) return null;
  const size = (index: number): number => Math.abs(moves[index] ?? 0);
  return (
    <ul className="movers" title="Price change since the last round (or since you sat down), from Pyth">
      {TICKERS.map((name, index) => {
        const move = moves[index] ?? 0;
        return (
          <li key={name} className={index === asset ? 'called' : ''}>
            {name} <b>{move < 0 ? '▼' : '▲'}{(Math.abs(move) / 10_000).toFixed(3)}%</b>{size(index) > size(asset) && <i> last round’s</i>}
          </li>
        );
      })}
    </ul>
  );
}

function Seats() {
  const { animals, alive, counts, calls, turn, table } = useScreen();
  return (
    <ul className="seats">
      {animals.map((animal, seat) => (
        <li key={animal} className={`${alive[seat] ? '' : 'gone'} ${turn === seat ? 'turn' : ''}`}>
          <strong>{seat === 0 ? 'You' : ANIMAL_NAME[animal]}{seat > 0 && table?.people[seat] && <i className="friend">friend</i>}</strong>
          <span>{alive[seat] ? `${counts[seat] ?? 0} cards` : 'out'}</span>
          {alive[seat] && <Phones answered={calls[seat] ?? 0} />}
        </li>
      ))}
      <li className="dare">Think you can cheat? Click someone’s cards.</li>
    </ul>
  );
}

/** Three lamps: each answered phone puts one out, and the floor always opens on the last. */
function Phones({ answered }: { answered: number }) {
  const left = CALLS - answered;
  return (
    <span className="phones" title={left <= 1 ? 'If this phone rings again, the floor opens' : `If this phone rings, the floor opens one time in ${left}`}>
      {Array.from({ length: CALLS }, (_, index) => <i key={index} className={index < answered ? 'out' : ''} />)}
      <em>{left <= 1 ? 'next phone: out' : `next phone: 1 in ${left}`}</em>
    </span>
  );
}
