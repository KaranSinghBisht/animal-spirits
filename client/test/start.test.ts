import { Keypair } from '@solana/web3.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROGRAM_ID } from '../src/chain/config';

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) });

/** Every transaction the page sent, and how many of each kind should fail first. */
const sent: string[] = [];
const failures: Record<string, number> = {};
const rollup = { phase: 0 };
vi.mock('../src/chain/send', () => ({
  send: async ({ name }: { name: string }) => {
    sent.push(name);
    if ((failures[name] ?? 0) > 0) {
      failures[name] = (failures[name] ?? 0) - 1;
      throw new Error(`${name} failed`);
    }
    if (name === 'start') rollup.phase = 1;
    return 'signature';
  },
}));
vi.mock('../src/chain/state', async (original) => ({
  ...(await original<typeof import('../src/chain/state')>()),
  decodeTable: () => ({ phase: rollup.phase }),
}));
const { Game } = await import('../src/chain/game');

function game(landed = true) {
  const made = new Game(Keypair.generate());
  const account = { owner: PROGRAM_ID, data: Buffer.alloc(1) };
  Object.assign(made, { signIn: async () => ({ getAccountInfo: async () => account }) });
  Object.assign(made.base, { getAddressLookupTable: async () => ({ value: null }), getAccountInfo: async () => (landed ? account : null) });
  return made;
}

describe('sitting down when things go wrong', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
    sent.length = 0;
    rollup.phase = 0;
    for (const name of Object.keys(failures)) delete failures[name];
    return () => vi.useRealTimers();
  });

  it('asks again when the rollup drops the start', async () => {
    failures.start = 2;
    const made = game();
    await made.sitDown([3, 2, 0, 1]);
    await made.start();
    expect(sent).toEqual(['sit', 'start', 'start', 'start']);
  });

  it('does not start twice when only the answer got lost', async () => {
    failures.start = 1;
    const made = game();
    await made.sitDown([3, 2, 0, 1]);
    rollup.phase = 1;
    await made.start();
    expect(sent).toEqual(['sit']);
  });

  it('goes back to the table it already paid for', async () => {
    failures.start = 4;
    const made = game();
    const first = await made.sitDown([3, 2, 0, 1]);
    await expect(made.start()).rejects.toThrow('start failed');
    expect(await made.sitDown([3, 2, 0, 1])).toEqual(first);
    await made.start();
    expect(sent.filter((name) => name === 'sit')).toHaveLength(1);
  });

  it('sends the same random bytes again, so an honest deal never looks wrong afterwards', async () => {
    failures.start = 4;
    const made = game();
    await made.sitDown([3, 2, 0, 1]);
    await expect(made.start()).rejects.toThrow('start failed');
    const first = made.witness.salt;
    expect(first).toHaveLength(32);
    await made.sitDown([3, 2, 0, 1]);
    await made.start();
    expect(made.witness.salt).toEqual(first);
  });

  it('buys a new table for different animals, or when the first never reached Solana', async () => {
    const made = game();
    await made.sitDown([3, 2, 0, 1]);
    await made.sitDown([0, 2, 3, 1]);
    const unlucky = game(false);
    failures.sit = 1;
    await expect(unlucky.sitDown([3, 2, 0, 1])).rejects.toThrow('sit failed');
    await unlucky.sitDown([3, 2, 0, 1]);
    expect(sent).toEqual(['sit', 'sit', 'sit', 'sit']);
  });

  it('never goes back to a table whose game has begun', async () => {
    const made = game();
    await made.sitDown([3, 2, 0, 1]);
    await made.start();
    await made.sitDown([3, 2, 0, 1]);
    expect(sent).toEqual(['sit', 'start', 'sit']);
  });
});
