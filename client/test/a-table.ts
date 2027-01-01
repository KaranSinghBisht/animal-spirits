import { PublicKey } from '@solana/web3.js';
import { NONE, PHASE, type TableState } from '../src/chain/state';

/** A table in the middle of a game, with only you at it. Change what a test cares about. */
export const aTable = (change: Partial<TableState> = {}): TableState => ({
  chair: 0, host: PublicKey.default, nonce: 7n, people: ['me', null, null, null], openedAt: 0, phase: PHASE.turn, animals: [3, 2, 0, 1],
  alive: [true, true, true, true], cards: [5, 5, 5, 5], calls: [0, 0, 0, 0], out: [0, 0, 0, 0], missed: [0, 0, 0, 0], collected: [false, false, false, false],
  round: 1, asset: 2, turn: 0, lastSeat: NONE, lastCount: 0, claimed: 0, ringing: NONE, winner: NONE, nextAt: 0, prices: [], moves: [0, 0, 0, 0],
  commitment: new Uint8Array(32), vrf: new Uint8Array(32), salts: [0, 1, 2, 3].map((seat) => new Uint8Array(32).fill(seat)), events: [], ...change,
});

export function pretendStorage(): Map<string, string> {
  const memory = new Map<string, string>();
  Object.assign(globalThis, { localStorage: {
    getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key),
  } });
  return memory;
}
