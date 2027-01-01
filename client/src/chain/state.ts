import type { Program } from '@coral-xyz/anchor';
import { PublicKey } from '@solana/web3.js';

export const NONE = 255;
export const SEATS = 4;
export const PHASE = { seated: 0, shuffling: 1, dealing: 2, turn: 3, phone: 4, over: 5, called: 6 } as const;
export const EVENT = { deal: 1, play: 2, call: 3, flip: 4, ring: 5, answer: 6, win: 7 } as const;
/** The program keeps an unused table this long, in seconds. */
export const WAITING_SECONDS = 15 * 60;
const [DRAWING_SECONDS, LINGER_SECONDS, STUCK_SECONDS] = [2 * 60, 5 * 60, 30 * 60];
/** Turns in a row someone may miss before the table stops waiting for them. */
export const PATIENCE = 2;

export interface TableEvent { no: number; kind: number; seat: number; a: number; b: number; c: number }

/** Seats are counted from your own chair: 0 is you. `chair` says which seat that really is. */
export interface TableState {
  chair: number;
  /** Who opened the table, whichever chair you're in. */
  host: PublicKey;
  nonce: bigint;
  /** Who plays each animal, or null for the house. */
  people: (string | null)[];
  openedAt: number;
  phase: number;
  animals: number[];
  alive: boolean[];
  cards: number[];
  calls: number[];
  /** 1 for the first seat out, 2 for the second, 0 while still sitting. */
  out: number[];
  missed: number[];
  collected: boolean[];
  round: number;
  asset: number;
  turn: number;
  lastSeat: number;
  lastCount: number;
  claimed: number;
  ringing: number;
  winner: number;
  nextAt: number;
  prices: bigint[];
  moves: number[];
  commitment: Uint8Array;
  vrf: Uint8Array;
  /** By real seat, because the shuffle was made in that order. */
  salts: Uint8Array[];
  /** The most recent events, oldest first. */
  events: TableEvent[];
}

export interface HandState { round: number; cards: number[]; left: number }

/** One person's trophies. Hats in the order bear, bull, swan, crab. */
export interface Trophies { hats: number[]; games: number; wins: number }

interface RawEvent { kind: number; seat: number; a: number; b: number; c: number }
type Raw = Record<string, unknown>;

/** As the program sees it, from seat 0. */
export function decodeTable(program: Program, data: Buffer): TableState {
  const raw = program.coder.accounts.decode('table', data) as Raw;
  const bytes = (value: unknown) => Uint8Array.from(value as number[]);
  const people = raw.people as PublicKey[];
  return {
    ...(raw as unknown as TableState),
    chair: 0,
    host: people[0] as PublicKey,
    nonce: BigInt(String(raw.nonce)),
    people: people.map((key) => (key.equals(PublicKey.default) ? null : key.toBase58())),
    openedAt: Number(raw.openedAt),
    nextAt: Number(raw.nextAt),
    prices: (raw.prices as { toString(): string }[]).map((price) => BigInt(price.toString())),
    commitment: bytes(raw.commitment),
    vrf: bytes(raw.vrf),
    salts: (raw.salts as unknown[]).map(bytes),
    events: ordered(raw.events as RawEvent[], Number(raw.eventCount)),
  };
}

/** The table turned so that `chair` becomes seat 0. Everyone sees themselves at the bottom of the picture. */
export function fromChair(table: TableState, chair: number): TableState {
  if (table.chair === chair) return table;
  const by = (chair - table.chair + SEATS) % SEATS;
  const turned = <T>(list: T[]): T[] => list.map((_, seat) => list[(seat + by) % SEATS] as T);
  const seen = (seat: number): number => (seat === NONE ? NONE : (seat - by + SEATS) % SEATS);
  return {
    ...table, chair,
    people: turned(table.people), animals: turned(table.animals), alive: turned(table.alive), cards: turned(table.cards),
    calls: turned(table.calls), out: turned(table.out), missed: turned(table.missed), collected: turned(table.collected),
    turn: seen(table.turn), lastSeat: seen(table.lastSeat), ringing: seen(table.ringing), winner: seen(table.winner),
    // A call is the one event that names a second seat.
    events: table.events.map((event) => ({ ...event, seat: seen(event.seat), a: event.kind === EVENT.call ? seen(event.a) : event.a })),
  };
}

/** Which seat this really is, for anything the program or the shuffle numbers. */
export const realSeat = (table: TableState, seat: number): number => (seat + table.chair) % SEATS;
export const peopleAt = (table: TableState): number[] => [0, 1, 2, 3].filter((seat) => table.people[seat] !== null);
/** Friends at the table besides you. */
export const friendsAt = (table: TableState): number[] => peopleAt(table).filter((seat) => seat !== 0);
export const someonePlays = (table: TableState): boolean => peopleAt(table).some((seat) => table.alive[seat]);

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

/** After the account's tag (8 bytes) and its owner (32). The program opens this account by hand, so its layout isn't in the generated file. */
const HATS_AT = 40;

export function decodeTrophies(data: Buffer): Trophies {
  const hats = [0, 1, 2, 3].map((animal) => data.readUInt16LE(HATS_AT + animal * 2));
  return { hats, games: data.readUInt32LE(HATS_AT + 8), wins: data.readUInt32LE(HATS_AT + 12) };
}

/** The same rule as `finished_with` in the program: whether anyone may clear this table away. */
export function finishedWith(table: TableState, now: number): boolean {
  if (table.phase === PHASE.seated) return now > table.openedAt + WAITING_SECONDS;
  if (table.phase === PHASE.shuffling) return now > table.nextAt + DRAWING_SECONDS;
  if (table.phase !== PHASE.over) return now > table.nextAt + STUCK_SECONDS;
  return now > table.nextAt + LINGER_SECONDS || peopleAt(table).every((seat) => table.collected[seat]);
}

/** The same rule as `must_call` in the program: nobody else has a card left to play. */
export function mustCall(table: TableState): boolean {
  if (table.lastSeat === NONE) return false;
  return table.cards[table.turn] === 0 || table.cards.every((count, seat) => seat === table.turn || count === 0);
}
