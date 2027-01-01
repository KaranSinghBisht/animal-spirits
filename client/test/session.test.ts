import { Keypair, type PublicKey } from '@solana/web3.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Watcher } from '../src/chain/game';
import { PHASE, type TableState } from '../src/chain/state';
import { type Ticket, written } from '../src/chain/ticket';
import type { Bar } from '../src/scene/types';
import { aTable, pretendStorage } from './a-table';

pretendStorage();
const page = { href: 'https://bar.test/', state: null };
vi.stubGlobal('location', { get href() { return page.href; }, get search() { return new URL(page.href).search; }, origin: 'https://bar.test' });
vi.stubGlobal('history', { state: null, replaceState: (_: unknown, __: string, url: URL) => { page.href = String(url); } });

const did: string[] = [];
const me = Keypair.generate().publicKey;
const host = Keypair.generate().publicKey;
const there = { key: Keypair.generate().publicKey, code: new Uint8Array(8).fill(7) };
const link = (key = there.key): string => `https://bar.test/?table=${written({ ...there, key })}`;
/** What the rollup would answer. */
const rollup = { left: (): Promise<unknown> => Promise.resolve(null), table: (_: PublicKey): TableState | null => null, collect: async (): Promise<boolean> => true, open: async (): Promise<void> => undefined };
let watcher: Watcher | null = null;
/** Every director made, so a test can end its game or see that it was stopped. */
const directors: { end(table: TableState): void; stopped: boolean }[] = [];
vi.mock('../src/play/director', () => ({
  Director: class {
    stopped = false;
    constructor(_: unknown, readonly end: (table: TableState) => void) { directors.push(this); }
    take() {}
    takeHand() {}
    rejoin() {}
    stop() { this.stopped = true; }
  },
}));
vi.mock('../src/chain/game', async (original) => ({
  ...(await original<typeof import('../src/chain/game')>()),
  Game: class {
    me = me;
    state: TableState | null = null;
    /** As if this page had been at that table all along. */
    ticket: Ticket | null = there;
    signIn = async () => undefined;
    signOut = () => undefined;
    unwatch = () => undefined;
    trophies = async () => ({ hats: [0, 0, 0, 0], games: 0, wins: 0 });
    unfinished = (ticket?: Ticket) => { if (ticket) did.push('look for my seat'); return rollup.left(); };
    visit = async (key: PublicKey) => rollup.table(key);
    resume = () => void did.push('resume');
    open = async (_: number[], nonce?: bigint, code?: Uint8Array) => { this.ticket = there; did.push(nonce ? `open ${nonce}` : 'open'); if (nonce) expect(code).toEqual(there.code); await rollup.open(); };
    forget = () => void did.push('forget');
    join = async (ticket: Ticket, seat: number) => { this.ticket = ticket; did.push(`join ${seat}`); expect(ticket.code).toEqual(there.code); };
    deal = async () => void did.push('deal');
    back = async () => void did.push('back');
    collect = () => rollup.collect();
    watch = (chair: number, heard: Watcher) => { did.push(`watch ${chair}`); watcher = heard; };
  },
}));
const { Session } = await import('../src/play/session');
const { useScreen, blank } = await import('../src/play/store');
const { tablePda } = await import('../src/chain/pdas');

/** A bar whose models arrive when the test says so. */
function slowBar() {
  let open = (): void => undefined;
  const ready = new Promise<void>((done) => (open = done));
  const act = async (): Promise<void> => undefined;
  const bar = { ready, seat: () => ready, view: act, peek: async (_: number, begun?: () => void) => begun?.(), unpeek: act, onCard: act, onRival: act, setSpeed: act } as unknown as Bar;
  return { bar, open: () => open() };
}
function openBar(): Bar {
  const { bar, open } = slowBar();
  open();
  return bar;
}
const settle = () => new Promise((done) => setTimeout(done, 5));
const screen = () => useScreen.getState();
const old = { ticket: there, table: aTable(), hand: { round: 1, cards: [0, 1, 2, 3, 4], left: 31 } };
const waiting = aTable({ host, phase: PHASE.seated, people: [host.toBase58(), null, null, null], openedAt: Date.now() / 1000 });

beforeEach(() => {
  did.length = 0;
  page.href = 'https://bar.test/';
  Object.assign(rollup, { left: () => Promise.resolve(null), table: () => null, collect: async () => true, open: async () => undefined });
  directors.length = 0;
  screen().set({ ...blank(), stage: 'lobby', company: 'house', invite: null });
});

describe('taking a seat', () => {
  it('opens no table until the bar is open', async () => {
    const { bar, open } = slowBar();
    const session = new Session(bar);
    const seated = session.takeSeat('crab');
    await settle();
    expect(did).toEqual([]);
    open();
    await seated;
    expect(did).toEqual(['open', 'deal', 'watch 0']);
    expect(screen().stage).toBe('playing');
    session.close();
  });

  it('goes back to an unfinished game instead of opening another', async () => {
    const { bar, open } = slowBar();
    rollup.left = () => new Promise((done) => setTimeout(() => done(old), 5));
    const session = new Session(bar);
    const warm = session.warmUp();
    const seated = session.takeSeat('crab');
    open();
    await Promise.all([warm, seated]);
    expect(did).toEqual(['resume', 'watch 0']);
    session.close();
  });

  it('does nothing on a page that can no longer show a game', async () => {
    const { bar, open } = slowBar();
    const session = new Session(bar);
    const seated = session.takeSeat('crab');
    session.close();
    screen().set({ stage: 'error' });
    open();
    await seated;
    await session.takeSeat('crab');
    expect(did).toEqual([]);
    expect(screen().stage).toBe('error');
  });

  it('forgets a table you walked away from while it was opening', async () => {
    let opened = (): void => undefined;
    rollup.open = () => new Promise((done) => (opened = done));
    const session = new Session(openBar());
    const seated = session.takeSeat('crab');
    await settle();
    expect(did).toEqual(['open']);
    session.home();
    opened();
    await seated;
    expect(did).toEqual(['open']);
    expect(screen().stage).toBe('lobby');
    session.close();
  });

  it('tries the same seat again after a failure', async () => {
    rollup.open = () => Promise.reject(new Error('offline'));
    const session = new Session(openBar());
    await session.takeSeat('bull');
    expect(screen().stage).toBe('error');
    rollup.open = async () => undefined;
    await session.retry();
    expect(screen()).toMatchObject({ stage: 'playing', animals: ['bull', 'swan', 'bear', 'crab'] });
    session.close();
  });

  it('goes back to the game instead of offering another, if the page lost touch with it', async () => {
    const session = new Session(openBar());
    screen().set({ stage: 'error' });
    rollup.left = () => Promise.reject(new Error('offline'));
    await session.retry();
    expect(screen().stage).toBe('error');
    rollup.left = async () => old;
    await session.retry();
    expect(did).toEqual(['resume', 'watch 0']);
    session.close();
  });
});

describe('playing with friends', () => {
  it('waits with a link, and starts when the table does', async () => {
    const session = new Session(openBar());
    screen().set({ company: 'friends' });
    await session.takeSeat('crab');
    expect(did).toEqual(['open', 'watch 0']);
    expect(screen()).toMatchObject({ stage: 'waiting', link: link() });
    expect(page.href).toBe(screen().link);
    watcher?.table(waiting);
    expect(screen().stage).toBe('waiting');
    watcher?.table({ ...waiting, phase: PHASE.shuffling });
    expect(screen().stage).toBe('playing');
    session.close();
  });

  it('lets someone with a link choose a free animal, and seats them where that animal sits', async () => {
    page.href = link();
    rollup.table = () => waiting;
    const session = new Session(openBar());
    await session.warmUp();
    expect(screen()).toMatchObject({ stage: 'pick', company: 'invited' });
    await session.takeSeat('bear');
    expect(did).toEqual(['join 2', 'watch 2']);
    expect(screen()).toMatchObject({ stage: 'waiting', animals: ['bear', 'bull', 'crab', 'swan'] });
    session.close();
  });

  it('puts someone who opens their own link again back in their chair', async () => {
    page.href = link();
    rollup.table = () => ({ ...waiting, people: [host.toBase58(), null, me.toBase58(), null] });
    rollup.left = async () => ({ ...old, table: { ...waiting, chair: 2 }, hand: null });
    const session = new Session(openBar());
    await session.warmUp();
    expect(did).toEqual(['look for my seat', 'resume', 'watch 2']);
    expect(screen().stage).toBe('waiting');
    session.close();
  });

  it.each([
    ['gone', null, /gone/],
    ['over', { ...waiting, phase: PHASE.over }, /gone/],
    ['already playing', { ...waiting, phase: PHASE.turn }, /already started/],
    ['full', { ...waiting, people: ['a', 'b', 'c', 'd'] }, /all four/],
  ])('says so when the table is %s, and then offers a table of your own', async (_, table, says) => {
    page.href = link();
    rollup.table = () => table;
    const session = new Session(openBar());
    await session.warmUp();
    expect(screen().stage).toBe('error');
    expect(screen().problem).toMatch(says);
    expect(page.href).toBe('https://bar.test/');
    await session.retry();
    expect(screen()).toMatchObject({ stage: 'pick', company: 'friends' });
    session.close();
  });

  it('tries the same link again after a bad connection', async () => {
    page.href = link();
    rollup.table = () => { throw new Error('offline'); };
    const session = new Session(openBar());
    await session.warmUp();
    expect(screen().stage).toBe('error');
    rollup.table = () => waiting;
    await session.retry();
    expect(screen().stage).toBe('pick');
    session.close();
  });

  it.each(['<script>', there.key.toBase58(), written(there).slice(0, -3), ''])('says so when the link is broken: "%s"', async (table) => {
    page.href = `https://bar.test/?table=${table}`;
    const session = new Session(openBar());
    await session.warmUp();
    expect(screen()).toMatchObject({ stage: 'error', problem: 'That link is incomplete. Ask your friend to send it again.' });
    expect(page.href).toBe('https://bar.test/');
    session.close();
  });

  it('never opens another table for someone whose link is still being looked up', async () => {
    page.href = link();
    let answer = (): void => undefined;
    rollup.table = () => new Promise((done) => (answer = () => done(waiting))) as never;
    const session = new Session(openBar());
    const warm = session.warmUp();
    await session.takeSeat('crab');
    expect(did).toEqual([]);
    answer();
    await warm;
    expect(screen().stage).toBe('pick');
    session.close();
  });

  it('leaves you alone if the lookup fails after you went elsewhere', async () => {
    page.href = link();
    let fail = (): void => undefined;
    rollup.table = () => new Promise((_, no) => (fail = () => no(new Error('offline')))) as never;
    const session = new Session(openBar());
    const warm = session.warmUp();
    await settle();
    session.home();
    fail();
    await warm;
    expect(screen().stage).toBe('lobby');
    session.close();
  });
});

describe('the same table again', () => {
  const over = { ...waiting, phase: PHASE.over, people: [host.toBase58(), null, me.toBase58(), null] };

  it('is opened by whoever opened the last one, under the next number', async () => {
    const session = new Session(openBar());
    screen().set({ stage: 'over', table: over });
    await session.rematch();
    expect(did).toEqual(['open 8', 'watch 0']);
    expect(screen().stage).toBe('waiting');
    session.close();
  });

  it('is found by their friends without a new link, in the same chair', async () => {
    const next = tablePda(host, 8n);
    rollup.table = (key) => (key.equals(next) ? { ...waiting, nonce: 8n } : null);
    const session = new Session(openBar());
    screen().set({ stage: 'over', table: { ...over, chair: 2, animals: [0, 1, 3, 2] } });
    await session.rematch();
    expect(did).toEqual(['join 2', 'watch 2']);
    expect(screen()).toMatchObject({ stage: 'waiting', animals: ['bear', 'bull', 'crab', 'swan'], link: link(next) });
    session.close();
  });
});

describe('the same table again, when it doesn’t go to plan', () => {
  const mine = { ...waiting, phase: PHASE.over, people: [host.toBase58(), null, me.toBase58(), null], chair: 2, animals: [0, 1, 3, 2] };
  const next = tablePda(host, 8n);
  const rematch = (table: () => TableState | null) => {
    rollup.table = (key) => (key.equals(next) ? table() : null);
    const session = new Session(openBar());
    screen().set({ stage: 'over', table: mine });
    return { session, done: session.rematch() };
  };

  it('waits until your friend opens it', async () => {
    vi.useFakeTimers();
    let open: TableState | null = null;
    const { session, done } = rematch(() => open);
    await vi.advanceTimersByTimeAsync(4000);
    expect(did).toEqual([]);
    open = { ...waiting, nonce: 8n };
    await vi.advanceTimersByTimeAsync(2000);
    await done;
    vi.useRealTimers();
    expect(did).toEqual(['join 2', 'watch 2']);
    session.close();
  });

  it('does not sit you down after you stopped waiting', async () => {
    let answer = (): void => undefined;
    const { session, done } = rematch(() => new Promise((yes) => (answer = () => yes({ ...waiting, nonce: 8n }))) as never);
    await settle();
    session.home();
    answer();
    await done;
    expect(did).toEqual([]);
    expect(screen().stage).toBe('lobby');
    session.close();
  });

  it('offers the free animals if somebody took your chair', async () => {
    const { session, done } = rematch(() => ({ ...waiting, nonce: 8n, people: [host.toBase58(), null, 'somebody', null] }));
    const { game } = session as unknown as { game: { join: () => Promise<void> } };
    game.join = () => Promise.reject(new Error('taken'));
    await done;
    expect(screen().stage).toBe('error');
    await session.retry();
    expect(screen()).toMatchObject({ stage: 'pick', company: 'invited' });
    session.close();
  });
});

describe('at the table', () => {
  const over = aTable({ phase: PHASE.over, winner: 1 });

  it('picks up your hats the moment the game ends, not when the picture has caught up', async () => {
    let picked = 0;
    rollup.collect = async () => { picked += 1; return true; };
    const session = new Session(openBar());
    await session.takeSeat('crab');
    watcher?.table(over);
    watcher?.table(over);
    await settle();
    expect([picked, screen().stage, screen().hats]).toEqual([1, 'playing', 'kept']);
    directors.at(-1)?.end(over);
    await settle();
    expect([picked, screen().stage]).toEqual([1, 'over']);
    session.close();
  });

  it('stops showing a table you have left', async () => {
    const session = new Session(openBar());
    await session.takeSeat('crab');
    session.home();
    expect(directors.map(({ stopped }) => stopped)).toEqual([true]);
    await session.takeSeat('crab');
    expect(directors.map(({ stopped }) => stopped)).toEqual([true, false]);
    session.close();
  });

  it('takes the finished table out of the address, so a reload doesn’t end in an error', async () => {
    const session = new Session(openBar());
    screen().set({ company: 'friends' });
    await session.takeSeat('crab');
    expect(page.href).toContain('?table=');
    directors.at(-1)?.end(over);
    expect(page.href).toBe('https://bar.test/');
    session.close();
  });

  it('says when the table closed before the hats were picked up', async () => {
    rollup.collect = async () => false;
    const session = new Session(openBar());
    await session.collect();
    expect(screen().hats).toBe('gone');
    session.close();
  });

  it('asks for your turns back only if the table had stopped waiting for you', async () => {
    const session = new Session(openBar());
    await session.takeSeat('crab');
    const { game } = session as unknown as { game: { state: TableState } };
    game.state = aTable({ missed: [1, 2, 0, 0] });
    session.here();
    await settle();
    expect(did).not.toContain('back');
    game.state = aTable({ missed: [2, 0, 0, 0] });
    session.here();
    session.here();
    expect(did.filter((what) => what === 'back')).toHaveLength(1);
    session.close();
  });

  it('says when the hats could not be picked up, and can try again', async () => {
    rollup.collect = () => Promise.reject(new Error('offline'));
    const session = new Session(openBar());
    await session.collect();
    expect(screen().hats).toBe('failed');
    rollup.collect = async () => true;
    await session.collect();
    expect(screen().hats).toBe('kept');
    session.close();
  });
});
