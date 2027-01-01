import { beforeEach, describe, expect, it, vi } from 'vitest';
import { aTable, pretendStorage } from './a-table';

const memory = pretendStorage();

const { Keypair } = await import('@solana/web3.js');
const { handPda, sealedPda } = await import('../src/chain/pdas');
const { Session } = await import('../src/play/session');
const { blank, useScreen } = await import('../src/play/store');

/** Peeks at the bear with the rollup answering in the given way, and lists every stamp shown. */
async function stamps(answer: () => Promise<unknown>): Promise<(string | null)[]> {
  vi.useFakeTimers();
  const bar = { onCard: () => undefined, onRival: () => undefined, peek: async (_: number, begun?: () => void) => begun?.(), unpeek: async () => undefined };
  const session = new Session(bar as never);
  Object.assign((session as unknown as { game: object }).game, { ticket: { key: Keypair.generate().publicKey, code: new Uint8Array(8) }, peek: answer });
  useScreen.getState().set({ ...blank(), stage: 'playing' });
  const shown: (string | null)[] = [];
  const stop = useScreen.subscribe((screen) => shown.push(screen.peekResult));
  const done = session.peek(2);
  await vi.runAllTimersAsync();
  await done;
  stop();
  vi.useRealTimers();
  expect(useScreen.getState().peeking).toBeNull();
  return shown.filter(Boolean);
}

describe('peeking', () => {
  beforeEach(() => memory.clear());

  it('stamps null only when the rollup answered null', async () => {
    expect(new Set(await stamps(async () => null))).toEqual(new Set(['null']));
  });

  it('admits it when the request failed', async () => {
    expect(new Set(await stamps(async () => { throw new Error('offline'); }))).toEqual(new Set(['no answer']));
  });

  it('would confess if the account could be read', async () => {
    expect(new Set(await stamps(async () => ({ data: [] })))).toEqual(new Set(['readable']));
  });

  it('asks for a friend’s own hand, and for the deck behind a house animal', async () => {
    const table = Keypair.generate().publicKey;
    const asked: string[] = [];
    const bar = { onCard: () => undefined, onRival: () => undefined, peek: async (_: number, begun?: () => void) => begun?.(), unpeek: async () => undefined };
    const session = new Session(bar as never);
    const state = aTable({ chair: 1, people: ['me', 'friend', null, null] });
    Object.assign((session as unknown as { game: object }).game, { ticket: { key: table, code: new Uint8Array(8) }, state, peek: async (key: { toBase58(): string }) => { asked.push(key.toBase58()); return null; } });
    vi.useFakeTimers();
    for (const seat of [1, 2] as const) {
      useScreen.getState().set({ ...blank(), stage: 'playing' });
      const done = session.peek(seat);
      await vi.runAllTimersAsync();
      await done;
    }
    vi.useRealTimers();
    expect(asked).toEqual([handPda(table, 2).toBase58(), sealedPda(table).toBase58()]);
  });
});
