import { describe, expect, it } from 'vitest';
import { EVENT, friendsAt, fromChair, mustCall, NONE, peopleAt, realSeat, someonePlays } from '../src/chain/state';
import { aTable } from './a-table';

const shared = aTable({
  people: ['host', null, 'friend', null], cards: [1, 2, 3, 4], out: [0, 1, 0, 0], turn: 2, lastSeat: 1, ringing: NONE, winner: 3,
  events: [{ no: 0, kind: EVENT.play, seat: 1, a: 2, b: 0, c: 1 }, { no: 1, kind: EVENT.call, seat: 2, a: 1, b: 0, c: 0 }, { no: 2, kind: EVENT.flip, seat: 1, a: 3, b: NONE, c: 1 }],
});

describe('the table from your own chair', () => {
  const mine = fromChair(shared, 2);

  it('puts you first and keeps the playing order', () => {
    expect(mine.people).toEqual(['friend', null, 'host', null]);
    expect(mine.animals).toEqual([0, 1, 3, 2]);
    expect(mine.cards).toEqual([3, 4, 1, 2]);
    expect(mine.out).toEqual([0, 0, 0, 1]);
  });

  it('turns every seat number, but not the "nobody" mark', () => {
    expect([mine.turn, mine.lastSeat, mine.winner, mine.ringing]).toEqual([0, 3, 1, NONE]);
  });

  it('turns both seats of a call, and leaves cards and counts in other events alone', () => {
    expect(mine.events.map(({ seat, a, b }) => [seat, a, b])).toEqual([[3, 2, 0], [0, 3, 0], [3, 3, NONE]]);
  });

  it('never touches what the shuffle numbers by real seat', () => {
    expect(mine.salts).toEqual(shared.salts);
    expect([0, 1, 2, 3].map((seat) => realSeat(mine, seat))).toEqual([2, 3, 0, 1]);
  });

  it('comes back the same from every chair', () => {
    for (const chair of [0, 1, 2, 3]) expect(fromChair(fromChair(shared, chair), 0)).toEqual(shared);
    expect(fromChair(fromChair(shared, 1), 2)).toEqual(mine);
  });

  it('gives the same rules answer from every chair', () => {
    const forced = aTable({ turn: 1, lastSeat: 0, cards: [3, 0, 2, 2] });
    const free = aTable({ turn: 1, lastSeat: 0, cards: [0, 2, 1, 0] });
    for (const chair of [0, 1, 2, 3]) expect([forced, free].map((table) => mustCall(fromChair(table, chair)))).toEqual([true, false]);
  });

  it('knows who is a person, a friend, and still playing', () => {
    expect(peopleAt(mine)).toEqual([0, 2]);
    expect(friendsAt(mine)).toEqual([2]);
    expect(someonePlays({ ...mine, alive: [false, true, true, true] })).toBe(true);
    expect(someonePlays({ ...mine, alive: [false, true, false, true] })).toBe(false);
  });
});
