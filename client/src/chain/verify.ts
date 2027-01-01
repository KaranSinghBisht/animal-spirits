import { sha256 } from '@noble/hashes/sha256';

/** The program's `logic/cards.rs`, line for line, so anyone can re-deal a finished game in their browser. */
const [SHUFFLE, FATAL] = [1, 2];
const DECK = 20;

const join = (...parts: (Uint8Array | number[])[]): Uint8Array => Uint8Array.from(parts.flatMap((part) => Array.from(part)));
const draw = (seed: Uint8Array, label: number, a: number, b: number): Uint8Array => sha256(join(seed, [label, a, b]));
const word = (bytes: Uint8Array, index: number): number => (bytes[index * 2] ?? 0) | ((bytes[index * 2 + 1] ?? 0) << 8);

/** The random draw plus everyone's own bytes, in the order of the real seats. */
export const seedOf = (vrf: Uint8Array, salts: Uint8Array[]): Uint8Array => sha256(join(vrf, ...salts));

export function deck(seed: Uint8Array, round: number): number[] {
  const cards = Array.from({ length: DECK }, (_, index) => Math.floor(index / 4));
  const low = draw(seed, SHUFFLE, round, 0);
  const high = draw(seed, SHUFFLE, round, 1);
  for (let index = DECK - 1; index > 0; index -= 1) {
    const step = DECK - 1 - index;
    const other = (step < 16 ? word(low, step) : word(high, step - 16)) % (index + 1);
    [cards[index], cards[other]] = [cards[other] ?? 0, cards[index] ?? 0];
  }
  return cards;
}

export const handOf = (seed: Uint8Array, round: number, seat: number): number[] => deck(seed, round).slice(seat * 5, seat * 5 + 5);
export const fatalCall = (seed: Uint8Array, seat: number): number => (word(draw(seed, FATAL, seat, 0), 0) % 3) + 1;

export function matches(vrf: Uint8Array, salts: Uint8Array[], commitment: Uint8Array): boolean {
  const hash = sha256(seedOf(vrf, salts));
  return hash.every((byte, index) => byte === commitment[index]);
}
