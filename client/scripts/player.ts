import type { Game } from '../src/chain/game';
import { type HandState, mustCall, NONE, PHASE, type TableState } from '../src/chain/state';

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

export interface Played { table: TableState; hands: Map<number, number[]>; refused: string[] }

/** Plays one seat until the game is over. */
export function playOut(game: Game, chair: number, limitMs: number, each?: (table: TableState) => void): Promise<Played> {
  const hands = new Map<number, number[]>();
  const refused: string[] = [];
  let hand: HandState | null = null;
  let busy = false;
  const act = async (table: TableState): Promise<void> => {
    if (busy || !hand || hand.round !== table.round || table.phase !== PHASE.turn || table.turn !== 0 || !table.alive[0]) return;
    busy = true;
    const choice = choose(table, hand);
    await (choice === 'call' ? game.call() : game.play(choice)).catch((error: Error) => refused.push(error.message));
    busy = false;
  };
  return new Promise((done, fail) => {
    const late = setTimeout(() => fail(new Error(`Seat ${chair} never saw the end of the game`)), limitMs);
    game.watch(chair, {
      hand: (next) => {
        hand = next;
        if (next.round && next.left) hands.set(next.round, hands.get(next.round) ?? next.cards);
        if (game.state) void act(game.state);
      },
      table: (table) => {
        each?.(table);
        if (table.phase !== PHASE.over) return void act(table);
        clearTimeout(late);
        game.unwatch();
        done({ table, hands, refused });
      },
    });
  });
}
