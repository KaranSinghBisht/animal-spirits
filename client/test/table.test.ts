import { Keypair, type PublicKey } from '@solana/web3.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROGRAM_ID } from '../src/chain/config';
import { PHASE, type TableState } from '../src/chain/state';
import { written } from '../src/chain/ticket';
import { aTable, pretendStorage } from './a-table';

const memory = pretendStorage();
/** Every transaction the page sent, and how many of each kind should fail first. `lost` ones work, but nobody hears about it. */
const sent: string[] = [];
const failures: Record<string, number> = {};
/** Why the program refuses, instead of a request that simply got lost. */
const refusals: Record<string, string> = {};
const lost = new Set<string>();
/** What the rollup holds, and what each instruction does to it. */
let table: TableState | null = null;
let effects: Record<string, () => void> = {};
vi.mock('../src/chain/send', () => ({
  send: async ({ name }: { name: string }) => {
    sent.push(name);
    if (failures[name]) {
      failures[name] -= 1;
      throw refusals[name] ? new Refused(refusals[name], `${name} refused`) : new Error(`${name} failed`);
    }
    effects[name]?.();
    if (lost.has(name)) throw new Error('no answer');
    return 'signature';
  },
}));
vi.mock('../src/chain/state', async (original) => ({ ...(await original<typeof import('../src/chain/state')>()), decodeTable: () => table, decodeHand: () => ({ round: 0, cards: [], left: 0 }) }));
const { Game } = await import('../src/chain/game');
const { Refused } = await import('../src/chain/sturdy');

const ANIMALS = [3, 2, 0, 1];
const there = { key: Keypair.generate().publicKey, code: new Uint8Array(8).fill(7) };

function game() {
  const made = new Game(Keypair.generate());
  const asked: PublicKey[][] = [];
  const { moves } = made as unknown as { moves: Record<string, (...args: never[]) => unknown> };
  for (const name of ['openTable', 'join', 'deal', 'collect']) vi.spyOn(moves, name).mockImplementation(((...args: PublicKey[]) => { asked.push(args); return []; }) as never);
  Object.assign(made, { signIn: async () => ({ getAccountInfo: async () => (table ? { owner: PROGRAM_ID, data: Buffer.alloc(1) } : null) }) });
  const me = made.me.toBase58();
  effects = {
    open: () => { table = aTable({ phase: PHASE.seated, people: [me, null, null, null] }); },
    join: () => { if (table) table = { ...table, people: ['host', null, me, null] }; },
    deal: () => { if (table) table = { ...table, phase: PHASE.shuffling }; },
    collect: () => { if (table) table = { ...table, collected: [true, true, true, true] }; },
  };
  return { made, asked, me };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
  sent.length = 0;
  table = null;
  lost.clear();
  memory.clear();
  for (const name of Object.keys(failures)) delete failures[name];
  for (const name of Object.keys(refusals)) delete refusals[name];
  return () => vi.useRealTimers();
});

describe('sitting down when things go wrong', () => {
  it('asks again when the rollup drops the deal', async () => {
    failures.deal = 2;
    const { made } = game();
    await made.open(ANIMALS);
    await made.deal();
    expect(sent).toEqual(['open', 'deal', 'deal', 'deal']);
  });

  it('does nothing twice when only the answer got lost', async () => {
    for (const name of ['open', 'deal']) lost.add(name);
    const { made } = game();
    await made.open(ANIMALS);
    await made.deal();
    expect(sent).toEqual(['open', 'deal']);
  });

  it('gives up after four tries', async () => {
    failures.open = 9;
    await expect(game().made.open(ANIMALS)).rejects.toThrow('open failed');
    expect(sent).toHaveLength(4);
  });

  it('sends the same random bytes every try, so an honest deal never looks wrong afterwards', async () => {
    failures.join = 4;
    table = aTable({ phase: PHASE.seated, people: ['host', null, null, null] });
    const { made } = game();
    await expect(made.join(there, 2)).rejects.toThrow('join failed');
    const first = made.witness.salt;
    expect(first).toHaveLength(32);
    await made.join(there, 2);
    expect(made.witness.salt).toEqual(first);
  });

  it('deals in a friend who sat down at the last moment', async () => {
    failures.deal = 1;
    const { made, asked, me } = game();
    await made.open(ANIMALS);
    const dealt = made.deal();
    await vi.waitFor(() => expect(sent).toContain('deal'));
    table = aTable({ phase: PHASE.seated, people: [me, null, 'late friend', null] });
    await dealt;
    expect(asked.slice(-2).map((args) => args[2])).toEqual([[0], [0, 2]]);
  });
});

describe('when the program says no', () => {
  it.each(['WrongCode', 'SeatTaken'])('does not ask again after %s', async (code) => {
    [failures.join, refusals.join] = [9, code];
    table = aTable({ phase: PHASE.seated, people: ['host', null, null, null] });
    await expect(game().made.join(there, 2)).rejects.toMatchObject({ code });
    expect(sent).toEqual(['join']);
  });

  it('clears old tables away if the bar is full, then tries again', async () => {
    [failures.open, refusals.open] = [1, 'BarFull'];
    const { made } = game();
    const swept = vi.spyOn(made, 'sweep').mockResolvedValue(3);
    await made.open(ANIMALS);
    expect(swept).toHaveBeenCalledTimes(1);
    expect(sent).toEqual(['open', 'open']);
  });

  it('still says that the bar is full if sweeping doesn’t help', async () => {
    [failures.open, refusals.open] = [9, 'BarFull'];
    const { made } = game();
    vi.spyOn(made, 'sweep').mockRejectedValue(new Error('offline'));
    await expect(made.open(ANIMALS)).rejects.toMatchObject({ code: 'BarFull' });
    expect(sent).toHaveLength(4);
  });
});

describe('the table this browser left behind', () => {
  it('is found again from your own chair, also while it still waits for friends', async () => {
    table = aTable({ phase: PHASE.seated, people: ['host', null, null, null] });
    const { made } = game();
    await made.join(there, 2);
    const left = await made.unfinished();
    expect(left).toMatchObject({ table: { chair: 2, animals: [0, 1, 3, 2] }, hand: null });
    expect(left && written(left.ticket)).toBe(written(there));
  });

  it('is forgotten once your hats are picked up, or once it is gone', async () => {
    const { made } = game();
    await made.open(ANIMALS);
    await made.collect();
    expect(await made.unfinished()).toBeNull();
    await made.open(ANIMALS);
    table = null;
    expect(await made.unfinished()).toBeNull();
    expect(memory.has('animal-spirits.table')).toBe(false);
  });

  it('is still remembered when an older table’s hats arrive late', async () => {
    const { made } = game();
    await made.open(ANIMALS, 1n);
    const collected = made.collect();
    const next = await made.open(ANIMALS, 2n);
    await collected;
    expect(memory.get('animal-spirits.table')).toBe(written(next));
  });

  it('says so if it was cleared before the hats were picked up', async () => {
    const { made } = game();
    await made.open(ANIMALS);
    table = null;
    expect(await made.collect()).toBe(false);
    expect(sent).toEqual(['open']);
  });

  it('ignores what an older version of the page wrote down', async () => {
    memory.set('animal-spirits.table', there.key.toBase58());
    table = aTable({ people: ['me', null, null, null] });
    expect(await game().made.unfinished()).toBeNull();
    expect(memory.has('animal-spirits.table')).toBe(false);
  });

  it('is not somebody else’s table', async () => {
    const { made } = game();
    await made.open(ANIMALS);
    table = aTable({ people: ['host', 'friend', null, null] });
    expect(await made.unfinished()).toBeNull();
  });
});
