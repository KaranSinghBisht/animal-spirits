import { keep } from './keep';
import { type HandState, NONE, PHASE, type TableState } from './state';
import { handOf, seedOf, matches } from './verify';

const NOTES = 'animal-spirits.notes';

/** What this browser wrote down while the game was still going. */
export interface Notes {
  table: string;
  /** The random bytes this browser sent. */
  salt: number[] | null;
  /** The shuffle's fingerprint, as first published. */
  fingerprint: number[] | null;
  /** Your own cards, by round. */
  hands: Record<number, number[]>;
}

export interface Verdict { fingerprint: boolean | null; salt: boolean | null; hands: number; wrong: number[] }

const same = (one: ArrayLike<number>, other: ArrayLike<number>): boolean => Array.from(one).join() === Array.from(other).join();

/** Keeps its own notes during a game, so the end can be checked against something the dealer can't change. */
export class Witness {
  constructor(private notes: Notes) {}

  /** Notes survive a refresh. Another table starts a clean page. */
  static at(table: string): Witness {
    const blank: Notes = { table, salt: null, fingerprint: null, hands: {} };
    try {
      const kept = JSON.parse(keep.get(NOTES) ?? 'null') as Notes | null;
      return new Witness(kept?.table === table ? { ...blank, ...kept } : blank);
    } catch {
      return new Witness(blank);
    }
  }

  /** The random bytes this browser already sent for this table, if it did. */
  get salt(): Uint8Array | null {
    return this.notes.salt && Uint8Array.from(this.notes.salt);
  }

  sent(salt: Uint8Array): void {
    this.write({ salt: Array.from(salt) });
  }

  sawTable(table: TableState): void {
    if (this.notes.fingerprint || table.phase < PHASE.dealing || table.phase === PHASE.over) return;
    this.write({ fingerprint: Array.from(table.commitment) });
  }

  sawHand(hand: HandState): void {
    // Nothing left to play in a hand we never saw means we're out and weren't dealt one.
    if (this.notes.hands[hand.round] || hand.round === 0 || hand.left === 0 || hand.cards.includes(NONE)) return;
    this.write({ hands: { ...this.notes.hands, [hand.round]: hand.cards } });
  }

  /** null means this browser has no note of it, so it can't say. */
  judge(end: TableState): Verdict {
    const { salt, fingerprint, hands } = this.notes;
    const seed = seedOf(end.vrf, end.salts);
    const rounds = Object.keys(hands).map(Number);
    return {
      fingerprint: fingerprint && matches(end.vrf, end.salts, Uint8Array.from(fingerprint)),
      salt: salt && same(salt, end.salts[end.chair] ?? []),
      hands: rounds.length,
      wrong: rounds.filter((round) => !same(hands[round] ?? [], handOf(seed, round, end.chair))),
    };
  }

  private write(change: Partial<Notes>): void {
    this.notes = { ...this.notes, ...change };
    keep.set(NOTES, JSON.stringify(this.notes));
  }
}
