import { beforeEach, describe, expect, it, vi } from 'vitest';

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) });

const { Keypair } = await import('@solana/web3.js');
const { Session } = await import('../src/play/session');
const { blank, useScreen } = await import('../src/play/store');

/** Peeks at the bear with the rollup answering in the given way, and lists every stamp shown. */
async function stamps(answer: () => Promise<unknown>): Promise<(string | null)[]> {
  vi.useFakeTimers();
  const bar = { onCard: () => undefined, onRival: () => undefined, peek: async (_: number, begun?: () => void) => begun?.(), unpeek: async () => undefined };
  const session = new Session(bar as never);
  Object.assign((session as unknown as { game: object }).game, { table: Keypair.generate().publicKey, peek: answer });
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
});
