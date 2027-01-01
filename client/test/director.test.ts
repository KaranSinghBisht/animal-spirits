import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT, type HandState, PHASE } from '../src/chain/state';
import { Director } from '../src/play/director';
import { blank, useScreen } from '../src/play/store';
import type { Bar } from '../src/scene/types';
import { aTable } from './a-table';

const acts: string[] = [];
const act = (name: string) => vi.fn(async (...args: unknown[]) => void acts.push(`${name} ${JSON.stringify(args)}`));
const bar = Object.fromEntries(
  ['deal', 'play', 'accuse', 'flip', 'ring', 'answer', 'win', 'turn', 'tell', 'callAsset', 'setHonest', 'setSelected', 'setSpeed'].map((name) => [name, act(name)]),
) as unknown as Bar;

const hand: HandState = { round: 1, cards: [2, 0, 4, 1, 3], left: 31 };
const table = aTable;
const event = (no: number, kind: number, seat: number, a = 0, b = 0, c = 0) => ({ no, kind, seat, a, b, c });
const quiet = () => new Promise((done) => setTimeout(done, 5));

describe('the director', () => {
  beforeEach(() => {
    acts.length = 0;
    useScreen.getState().set({ ...blank(), animals: ['crab', 'swan', 'bear', 'bull'] });
  });

  it('shows a deal, then hands over the turn with honest cards marked', async () => {
    const director = new Director(bar, () => undefined);
    director.takeHand(hand);
    director.take(table({ events: [event(0, EVENT.deal, 0, 2, 1)] }));
    await quiet();
    expect(useScreen.getState().yourMove).toBe(true);
    expect(acts).toContain('deal [[5,5,5,5],["ETH","SOL","CASH","BTC","GOLD"]]');
    expect(acts.at(-1)).toBe('setHonest [[0,2]]');
  });

  it('never replays an event it has already shown', async () => {
    const director = new Director(bar, () => undefined);
    director.takeHand(hand);
    const deal = event(0, EVENT.deal, 0, 2, 1);
    director.take(table({ events: [deal] }));
    await quiet();
    director.take(table({ turn: 1, events: [deal, event(1, EVENT.play, 0, 2, 0b101)] }));
    await quiet();
    expect(acts.filter((line) => line.startsWith('deal'))).toHaveLength(1);
    expect(acts).toContain('play [0,2,[0,2]]');
    expect(useScreen.getState()).toMatchObject({ yourMove: false, counts: [3, 5, 5, 5] });
  });

  it('waits for a late hand instead of showing the last round’s cards', async () => {
    const director = new Director(bar, () => undefined);
    director.takeHand(hand);
    director.take(table({ round: 2, events: [event(0, EVENT.deal, 0, 2, 2)] }));
    await quiet();
    expect(acts.some((line) => line.startsWith('deal'))).toBe(false);
    director.takeHand({ round: 2, cards: [1, 1, 1, 1, 1], left: 31 });
    await vi.waitFor(() => expect(acts).toContain('deal [[5,5,5,5],["BTC","BTC","BTC","BTC","BTC"]]'));
  });

  it('puts every card you still hold back in your hand after a refresh', async () => {
    const director = new Director(bar, () => undefined);
    await director.rejoin(table({ cards: [4, 5, 3, 5] }), { ...hand, left: 0b11110 });
    expect(acts).toContain('deal [[5,5,3,5],["ETH","SOL","CASH","BTC","GOLD"]]');
    expect(acts).toContain('play [0,1,[0]]');
    expect(useScreen.getState()).toMatchObject({ yourMove: true, counts: [4, 5, 3, 5] });
  });

  it('deals your cards again with their faces when they come too late for the deal', async () => {
    vi.useFakeTimers();
    try {
      const director = new Director(bar, () => undefined);
      director.take(table({ events: [event(0, EVENT.deal, 0, 2, 1)] }));
      await vi.advanceTimersByTimeAsync(25_000);
      expect(acts).toContain('deal [[5,5,5,5],[]]');
      expect(useScreen.getState().yourMove).toBe(false);
      director.takeHand(hand);
      await vi.advanceTimersByTimeAsync(10);
      expect(acts).toContain('deal [[5,5,5,5],["ETH","SOL","CASH","BTC","GOLD"]]');
      expect(useScreen.getState().yourMove).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not give the turn back when your own move echoes before the table does', async () => {
    const director = new Director(bar, () => undefined);
    director.takeHand(hand);
    director.take(table({ events: [event(0, EVENT.deal, 0, 2, 1)] }));
    await quiet();
    useScreen.getState().set({ yourMove: false });
    director.takeHand({ ...hand, left: 0b11110 });
    await quiet();
    expect(useScreen.getState().yourMove).toBe(false);
  });

  it('ends the game once, after the last fall has been shown', async () => {
    const ended = vi.fn();
    const director = new Director(bar, ended);
    director.take(table({
      phase: PHASE.over, winner: 0, alive: [true, false, false, false],
      events: [event(0, EVENT.answer, 3, 1, 2), event(1, EVENT.win, 0)],
    }));
    await quiet();
    expect(acts.filter((line) => /^(answer|win)/.test(line))).toEqual(['answer [3,true]', 'win [0]']);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(useScreen.getState().alive[3]).toBe(false);
    director.take(table({ phase: PHASE.over, winner: 0 }));
    await quiet();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('sets the bar again when more happened than the table still remembers', async () => {
    const director = new Director(bar, () => undefined);
    director.takeHand(hand);
    director.take(table({ events: [event(0, EVENT.deal, 0, 2, 1)] }));
    await quiet();
    acts.length = 0;
    // A phone slept through 40 events, your own fall and the bull's among them.
    director.take(table({ round: 5, asset: 1, alive: [false, true, true, false], cards: [0, 3, 2, 0], calls: [2, 1, 0, 3], turn: 1, events: [event(41, EVENT.play, 2, 1)] }));
    await quiet();
    expect(useScreen.getState()).toMatchObject({ alive: [false, true, true, false], counts: [0, 3, 2, 0], calls: [2, 1, 0, 3], yourMove: false });
    expect(acts.filter((line) => line.startsWith('answer'))).toEqual(['answer [0,true]', 'answer [3,true]']);
    expect(acts).toContain('deal [[0,3,2,0],[]]');
    expect(acts.some((line) => line.startsWith('play'))).toBe(false);
  });

  it('gives you your cards after a gap as soon as they arrive', async () => {
    const director = new Director(bar, () => undefined);
    director.takeHand(hand);
    director.take(table({ events: [event(0, EVENT.deal, 0, 2, 1)] }));
    await quiet();
    director.take(table({ round: 4, events: [event(30, EVENT.deal, 0, 2, 4)] }));
    await quiet();
    expect(useScreen.getState().yourMove).toBe(false);
    director.takeHand({ round: 4, cards: [1, 1, 1, 1, 1], left: 31 });
    await vi.waitFor(() => expect(useScreen.getState().yourMove).toBe(true));
    expect(acts).toContain('deal [[5,5,5,5],["BTC","BTC","BTC","BTC","BTC"]]');
  });

  it('shows and reports nothing more once the visitor has left', async () => {
    const ended = vi.fn();
    const director = new Director(bar, ended);
    director.take(table({ phase: PHASE.over, winner: 2, events: [event(0, EVENT.answer, 3, 1, 2), event(1, EVENT.win, 2)] }));
    director.stop();
    await quiet();
    director.take(table({ phase: PHASE.over, winner: 2, events: [event(2, EVENT.win, 2)] }));
    await quiet();
    expect(ended).not.toHaveBeenCalled();
    expect(acts.some((line) => line.startsWith('win'))).toBe(false);
  });

  it('drops an old error once the game goes on', async () => {
    const director = new Director(bar, () => undefined);
    director.takeHand(hand);
    director.take(table({ events: [event(0, EVENT.deal, 0, 2, 1)] }));
    await quiet();
    useScreen.getState().set({ problem: 'It isn’t your turn.' });
    director.take(table({ turn: 1, events: [event(1, EVENT.play, 0, 1, 1)] }));
    await quiet();
    expect(useScreen.getState().problem).toBeNull();
  });

  it('hurries only once nobody is left to wait for', async () => {
    const director = new Director(bar, () => undefined);
    director.take(table({ people: ['me', null, 'friend', null], alive: [false, true, true, true] }));
    expect(acts).not.toContain('setSpeed [3]');
    director.take(table({ people: ['me', null, 'friend', null], alive: [false, true, false, true] }));
    expect(acts).toContain('setSpeed [3]');
    await quiet();
  });
});
