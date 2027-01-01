import { describe, expect, it } from 'vitest';
import { deck, fatalCall, handOf, matches, seedOf } from '../src/chain/verify';
import deals from './deals.json';

const bytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

describe('the browser re-deals exactly what the program dealt', () => {
  it.each(deals)('seed $commitment', ({ vrf, salts, commitment, decks, fatal }) => {
    const seed = seedOf(bytes(vrf), salts.map(bytes));
    expect(matches(bytes(vrf), salts.map(bytes), bytes(commitment))).toBe(true);
    decks.forEach((cards, index) => expect(deck(seed, index + 1)).toEqual(cards));
    expect([0, 1, 2, 3].map((seat) => fatalCall(seed, seat))).toEqual(fatal);
    expect(handOf(seed, 1, 2)).toEqual(decks[0]?.slice(10, 15));
  });

  it('notices if anybody’s random bytes were changed', () => {
    const [first] = deals;
    if (!first) throw new Error('No deals to check');
    for (const seat of [0, 1, 2, 3]) {
      const salts = first.salts.map(bytes);
      const salt = salts[seat] as Uint8Array;
      salt[0] = (salt[0] ?? 0) ^ 1;
      expect(matches(bytes(first.vrf), salts, bytes(first.commitment))).toBe(false);
    }
  });
});
