import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bar } from '../src/scene/types';

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) });

const did: string[] = [];
const left = { answer: (): Promise<unknown> => Promise.resolve(null) };
vi.mock('../src/play/faucet', () => ({ fundGuest: async () => void did.push('fund') }));
vi.mock('../src/play/director', () => ({ Director: class { take() {} takeHand() {} rejoin() {} } }));
vi.mock('../src/chain/game', () => ({
  Game: class {
    state = null;
    signIn = async () => undefined;
    signOut = () => undefined;
    unwatch = () => undefined;
    holdings = async () => ({ cards: [], hats: [0, 0, 0, 0] });
    unfinished = () => left.answer();
    resume = () => void did.push('resume');
    sitDown = async () => void did.push('sit');
    start = async () => void did.push('start');
    watch = () => void did.push('watch');
    call = async () => did.push('call');
  },
}));
const { Session } = await import('../src/play/session');
const { useScreen, blank } = await import('../src/play/store');

/** A bar whose models arrive when the test says so. */
function slowBar() {
  let open = (): void => undefined;
  const ready = new Promise<void>((done) => (open = done));
  const act = async (): Promise<void> => undefined;
  const bar = { ready, seat: () => ready, view: act, peek: async (_: number, begun?: () => void) => begun?.(), unpeek: act, onCard: act, onRival: act, setSpeed: act } as unknown as Bar;
  return { bar, open: () => open() };
}
const old = { table: { animals: [0, 1, 2, 3] }, hand: {} };

describe('taking a seat', () => {
  beforeEach(() => {
    did.length = 0;
    left.answer = () => Promise.resolve(null);
    useScreen.getState().set({ ...blank(), stage: 'lobby' });
  });

  it('spends nothing until the bar is open', async () => {
    const { bar, open } = slowBar();
    const session = new Session(bar);
    const seated = session.takeSeat('crab');
    await new Promise((done) => setTimeout(done, 5));
    expect(did).not.toContain('sit');
    open();
    await seated;
    expect(did).toEqual(['fund', 'sit', 'start', 'watch']);
    session.close();
  });

  it('goes back to an unfinished game instead of buying a new table over it', async () => {
    const { bar, open } = slowBar();
    left.answer = () => new Promise((done) => setTimeout(() => done(old), 5));
    const session = new Session(bar);
    const warm = session.warmUp();
    const seated = session.takeSeat('crab');
    open();
    await Promise.all([warm, seated]);
    expect(did).toEqual(['resume', 'watch']);
    session.close();
  });

  it('would rather say no than forget a game it could not look for', async () => {
    const { bar, open } = slowBar();
    left.answer = () => Promise.reject(new Error('offline'));
    const session = new Session(bar);
    void session.warmUp();
    open();
    await session.takeSeat('crab');
    expect(useScreen.getState().stage).toBe('error');
    expect(did).not.toContain('sit');
    left.answer = () => Promise.resolve(old);
    await session.takeSeat('crab');
    expect(did).toEqual(['resume', 'watch']);
    session.close();
  });

  it('leaves the reload screen alone once the page has given up', async () => {
    const { bar, open } = slowBar();
    left.answer = () => new Promise((done) => setTimeout(() => done(old), 5));
    const session = new Session(bar);
    void session.warmUp();
    const seated = session.takeSeat('crab');
    session.close();
    useScreen.getState().set({ stage: 'error' });
    open();
    await seated;
    await session.takeSeat('crab');
    expect(useScreen.getState().stage).toBe('error');
    expect(did).not.toContain('sit');
    expect(did).not.toContain('watch');
  });

  it('does not start a game on a page that can no longer show one', async () => {
    const { bar, open } = slowBar();
    const session = new Session(bar);
    const seated = session.takeSeat('crab');
    session.close();
    open();
    await seated;
    expect(did).not.toContain('sit');
    expect(did).not.toContain('watch');
  });
});
