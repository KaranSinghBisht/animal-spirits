import { type HandState, mustCall, NONE, type TableState } from '../src/chain/state';

/** Four of the asset and four cash. */
const HONEST = 8;
const CASH = 4;

/** Honest when it can be, and calls when the claims can't all be true. */
export function choose(table: TableState, hand: HandState): number | 'call' {
  const held = [0, 1, 2, 3, 4].filter((card) => (hand.left >> card) & 1);
  const good = (card: number): boolean => hand.cards[card] === table.asset || hand.cards[card] === CASH;
  const mine = hand.cards.filter((card) => card === table.asset || card === CASH).length;
  const answering = table.lastSeat !== NONE && table.lastSeat !== 0;
  const crowded = table.claimed + held.filter(good).length > HONEST - 2 || (table.lastCount === 2 && mine >= 3);
  if (mustCall(table) || (answering && crowded)) return 'call';
  return 1 << (held.find(good) ?? held[0] ?? 0);
}
