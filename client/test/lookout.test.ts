import { Keypair } from '@solana/web3.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '../src/chain/game';
import { PHASE, type TableState } from '../src/chain/state';
import { Lookout } from '../src/play/lookout';
import { blank, type Stage, useScreen } from '../src/play/store';
import { aTable } from './a-table';

const now = (): number => Date.now() / 1000;
const ticked = vi.fn(async () => 'signature');

/** A page that last saw `seen`, while the rollup would answer `real`. */
function lookout(stage: Stage, seen: TableState | null, real: () => Promise<TableState | null>) {
  useScreen.getState().set({ ...blank(), stage });
  const said: [string, boolean][] = [];
  const game = { table: Keypair.generate().publicKey, state: seen, visit: real, tick: ticked } as unknown as Game;
  return { said, watch: new Lookout(game, (problem, final) => void said.push([problem, final])) };
}

beforeEach(() => { vi.useFakeTimers(); ticked.mockClear(); });
afterEach(() => void vi.useRealTimers());

describe('watching over a table', () => {
  it('ticks a table that is late', async () => {
    const late = aTable({ nextAt: now() - 10 });
    const { watch, said } = lookout('playing', late, async () => late);
    await vi.advanceTimersByTimeAsync(2100);
    expect(ticked).toHaveBeenCalledTimes(1);
    expect(said).toEqual([]);
    watch.stop();
  });

  it('only looks if the table is fine and the page was asleep', async () => {
    const { watch, said } = lookout('playing', aTable({ nextAt: now() - 600 }), async () => aTable({ nextAt: now() + 20 }));
    await vi.advanceTimersByTimeAsync(2100);
    expect(ticked).not.toHaveBeenCalled();
    expect(said).toEqual([]);
    watch.stop();
  });

  it('says that the table is gone after two empty answers', async () => {
    const { watch, said } = lookout('playing', aTable({ nextAt: now() - 600 }), async () => null);
    await vi.advanceTimersByTimeAsync(2100);
    expect(said).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(said).toEqual([[expect.stringMatching(/gone/), true]]);
    watch.stop();
  });

  it('keeps trying while nobody answers, then says so without giving up the game', async () => {
    const { watch, said } = lookout('playing', aTable({ nextAt: now() - 600 }), () => Promise.reject(new Error('offline')));
    await vi.advanceTimersByTimeAsync(8100);
    expect(said).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(said).toEqual([[expect.stringMatching(/isn’t answering/), false]]);
    watch.stop();
  });

  it('closes a waiting room after 15 minutes only if nobody has dealt', async () => {
    const seen = aTable({ phase: PHASE.seated, openedAt: now() - 901 });
    const dealt = lookout('waiting', seen, async () => aTable({ phase: PHASE.turn }));
    await vi.advanceTimersByTimeAsync(2100);
    expect(dealt.said).toEqual([]);
    dealt.watch.stop();
    const idle = lookout('waiting', seen, async () => seen);
    await vi.advanceTimersByTimeAsync(2100);
    expect(idle.said).toEqual([[expect.stringMatching(/Nobody dealt/), true]]);
    idle.watch.stop();
  });

  it('gives a shuffle half a minute from the deal, however long the table waited before', async () => {
    const shuffling = aTable({ phase: PHASE.shuffling });
    const { watch, said } = lookout('playing', shuffling, async () => shuffling);
    await vi.advanceTimersByTimeAsync(20_000);
    watch.dealtIn();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(said).toEqual([]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(said[0]).toEqual([expect.stringMatching(/never arrived/), true]);
    watch.stop();
  });

  it('says nothing once it has been told to stop, even if an answer was on its way', async () => {
    let answer = (): void => undefined;
    const { watch, said } = lookout('playing', aTable({ nextAt: now() - 600 }), () => new Promise((done) => (answer = () => done(null))));
    await vi.advanceTimersByTimeAsync(2100);
    watch.stop();
    answer();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(said).toEqual([]);
  });
});
