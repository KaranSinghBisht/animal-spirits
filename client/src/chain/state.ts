import type { Program } from '@coral-xyz/anchor';
import type { PublicKey } from '@solana/web3.js';

export const NONE = 255;
export const PHASE = { seated: 0, shuffling: 1, dealing: 2, turn: 3, phone: 4, over: 5, called: 6 } as const;
export const EVENT = { deal: 1, play: 2, call: 3, flip: 4, ring: 5, answer: 6, win: 7 } as const;

export interface TableEvent { no: number; kind: number; seat: number; a: number; b: number; c: number }

export interface TableState {
  host: PublicKey;
  phase: number;
  animals: number[];
  alive: boolean[];
  cards: number[];
  calls: number[];
  /** 1 for the first seat out, 2 for the second, 0 while still sitting. */
  out: number[];
  round: number;
  asset: number;
  turn: number;
  lastSeat: number;
  lastCount: number;
  claimed: number;
  ringing: number;
  winner: number;
  settled: boolean;
  nextAt: number;
  prices: bigint[];
  moves: number[];
  commitment: Uint8Array;
  vrf: Uint8Array;
  salt: Uint8Array;
  /** The most recent events, oldest first. */
  events: TableEvent[];
}

export interface HandState { round: number; cards: number[]; left: number }

interface RawEvent { kind: number; seat: number; a: number; b: number; c: number }
type Raw = Record<string, unknown>;

export function decodeTable(program: Program, data: Buffer): TableState {
  const raw = program.coder.accounts.decode('table', data) as Raw;
  const bytes = (value: unknown) => Uint8Array.from(value as number[]);
  return {
    ...(raw as unknown as TableState),
    nextAt: Number(raw.nextAt),
    prices: (raw.prices as { toString(): string }[]).map((price) => BigInt(price.toString())),
    commitment: bytes(raw.commitment),
    vrf: bytes(raw.vrf),
    salt: bytes(raw.salt),
    events: ordered(raw.events as RawEvent[], Number(raw.eventCount)),
  };
}

function ordered(ring: RawEvent[], count: number): TableEvent[] {
  const events: TableEvent[] = [];
  for (let no = Math.max(0, count - ring.length); no < count; no += 1) {
    const event = ring[no % ring.length];
    if (event) events.push({ ...event, no });
  }
  return events;
}

export function decodeHand(program: Program, data: Buffer): HandState {
  const raw = program.coder.accounts.decode('hand', data) as unknown as HandState;
  return { round: raw.round, cards: Array.from(raw.cards), left: raw.left };
}

/** The same rule as `must_call` in the program: nobody else has a card left to play. */
export function mustCall(table: TableState): boolean {
  if (table.lastSeat === NONE) return false;
  return table.cards[table.turn] === 0 || table.cards.every((count, seat) => seat === table.turn || count === 0);
}
