import { Keypair } from '@solana/web3.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Game } from '../src/chain/game';

vi.mock('../src/chain/state', async (original) => ({
  ...(await original<typeof import('../src/chain/state')>()),
  decodeTable: (_: unknown, data: Buffer) => ({ chair: 0, note: data.toString() }),
}));

const reply = (slot: number, note: string) => ({ context: { slot }, value: [null, { data: Buffer.from(note) }] });

/** A game whose rollup answers polls only when the test says so. */
function slowTable() {
  const answers: ((value: ReturnType<typeof reply>) => void)[] = [];
  const game = new Game(Keypair.generate());
  const rollup = {
    onAccountChange: () => 1,
    removeAccountChangeListener: async () => undefined,
    getMultipleAccountsInfoAndContext: () => new Promise((done) => answers.push(done)),
  };
  Object.assign(game, { rollup, ticket: { key: Keypair.generate().publicKey, code: new Uint8Array(8) }, witness: { sawTable: () => undefined, sawHand: () => undefined } });
  const heard: string[] = [];
  game.watch(0, { table: (state) => void heard.push((state as unknown as { note: string }).note), hand: () => undefined });
  return { game, answers, heard };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('ignores an answer from an older block than the newest one seen', async () => {
  const { game, answers, heard } = slowTable();
  await vi.advanceTimersByTimeAsync(1100);
  answers[1]?.(reply(20, 'newer'));
  await vi.advanceTimersByTimeAsync(1);
  answers[0]?.(reply(10, 'older'));
  await vi.advanceTimersByTimeAsync(1);
  expect(heard).toEqual(['newer']);
  game.unwatch();
});

it('says nothing more once it has been told to stop, even if a poll was on its way', async () => {
  const { game, answers, heard } = slowTable();
  await vi.advanceTimersByTimeAsync(600);
  game.unwatch();
  answers[0]?.(reply(10, 'late'));
  await vi.advanceTimersByTimeAsync(1);
  expect(answers).toHaveLength(1);
  expect(heard).toEqual([]);
});

it('does not pile up questions while the rollup is slow, and goes on once it answers', async () => {
  const { game, answers } = slowTable();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(answers).toHaveLength(2);
  answers[0]?.(reply(10, 'at last'));
  await vi.advanceTimersByTimeAsync(600);
  expect(answers).toHaveLength(3);
  game.unwatch();
});
