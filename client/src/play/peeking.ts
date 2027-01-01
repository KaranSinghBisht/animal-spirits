import type { Game } from '../chain/game';
import { handPda, sealedPda } from '../chain/pdas';
import { realSeat } from '../chain/state';
import type { Bar, Seat } from '../scene/types';
import { type PeekResult, useScreen } from './store';

/** A peek must not hold up your turn. */
const PEEK_MS = 4000;
const STAMP_MS = 2400;

/** Really asks the rollup for a rival's cards: a friend's own hand, or the account that holds the deck for a house animal. */
export async function peekAt(game: Game, bar: Bar, seat: Seat): Promise<void> {
  const { stage, alive, leaning, set } = useScreen.getState();
  const { table, state } = game;
  if (stage !== 'playing' || leaning || seat === 0 || !alive[seat] || !table) return;
  const account = state?.people[seat] ? handPda(table, realSeat(state, seat)) : sealedPda(table);
  set({ leaning: true });
  try {
    let asked: Promise<PeekResult> | undefined;
    // The camera waits for whatever is happening at the table, so the words wait for the camera.
    await bar.peek(seat, () => {
      set({ peeking: seat, peekResult: null });
      const late = new Promise<PeekResult>((done) => setTimeout(() => done('no answer'), PEEK_MS));
      asked = Promise.race([late, game.peek(account).then((found): PeekResult => (found ? 'readable' : 'null'), (): PeekResult => 'no answer')]);
    });
    set({ peekResult: (await asked) ?? 'no answer' });
    await stampSeen();
    set({ peeking: null, peekResult: null });
    await bar.unpeek();
  } finally {
    set({ leaning: false, peeking: null, peekResult: null });
  }
}

/** Long enough to read the stamp, or until the next click or tap. A stray tap on a phone shouldn't cost you your turn. */
function stampSeen(): Promise<void> {
  return new Promise((done) => {
    const target = typeof window === 'undefined' ? null : window;
    const finish = (): void => {
      clearTimeout(timer);
      target?.removeEventListener('pointerdown', finish);
      done();
    };
    const timer = setTimeout(finish, STAMP_MS);
    target?.addEventListener('pointerdown', finish);
  });
}
