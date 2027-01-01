import type { AccountInfo, Connection, Keypair, PublicKey, TransactionInstruction } from '@solana/web3.js';
import { PROGRAM_ID } from './config';
import { keep } from './keep';
import { handPda, regularPda, tablePda } from './pdas';
import { Moves, openProgram } from './program';
import { openRollup } from './rollup';
import { send } from './send';
import { decodeHand, decodeTable, decodeTrophies, fromChair, type HandState, peopleAt, PHASE, realSeat, type TableState, type Trophies } from './state';
import { Refused, Told } from './sturdy';
import { leftovers } from './sweep';
import { newCode, type Ticket, ticketFrom, written } from './ticket';
import { tableNow } from './time';
import { watchAccounts } from './watch';
import { Witness } from './witness';

const LAST_TABLE = 'animal-spirits.table';
const TRIES = 4;
const PATIENCE_MS = 45_000;
/** Asking again won't change the answer to these. */
const FINAL = ['WrongCode', 'SeatTaken'];
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const newSalt = (): Uint8Array => crypto.getRandomValues(new Uint8Array(32));

export const GONE = 'That table is gone. Tables close when a game ends, or after 15 minutes if nobody deals.';

export interface Watcher {
  table(state: TableState): void;
  hand(state: HandState): void;
}

/** A table this browser left behind. `hand` is null while it is still waiting for friends. */
export interface Unfinished { ticket: Ticket; table: TableState; hand: HandState | null }

/** One person's seat at the bar. Everything happens on the private rollup, and none of it costs anything. */
export class Game {
  private readonly program = openProgram();
  private readonly moves = new Moves(this.program);
  private rollup: Connection | null = null;
  private signedIn: Promise<Connection> | null = null;
  private stop: (() => void) | null = null;
  ticket: Ticket | null = null;
  state: TableState | null = null;
  /** This browser's own notes on the game, for checking the deal afterwards. */
  witness = Witness.at('');

  constructor(readonly key: Keypair) {}

  get me(): PublicKey {
    return this.key.publicKey;
  }

  get table(): PublicKey | null {
    return this.ticket?.key ?? null;
  }

  /** Can run early, so the sign-in is done before anyone presses a button. */
  signIn(): Promise<Connection> {
    this.signedIn ??= openRollup(this.key).then((rollup) => (this.rollup = rollup)).catch((error: unknown) => {
      this.signedIn = null;
      throw error;
    });
    return this.signedIn;
  }

  /** After a failure, the next attempt asks for a new pass instead of trusting the old one. */
  signOut(): void {
    this.signedIn = null;
  }

  /** `animals` in playing order, yours first. House animals play the others until a friend sits down with the ticket. */
  async open(animals: number[], nonce = BigInt(Date.now()), code = newCode()): Promise<Ticket> {
    const ticket = { key: tablePda(this.me, nonce), code };
    this.sitAt(ticket);
    const salt = this.promise();
    const there = async (): Promise<boolean> => (await this.visit(ticket.key)) !== null;
    await this.surely('open', there, () => this.moves.openTable(this.me, nonce, animals, salt, code));
    return ticket;
  }

  /** Plays the house animal in that real seat at a friend's table. */
  async join(ticket: Ticket, seat: number): Promise<void> {
    this.sitAt(ticket);
    const salt = this.promise();
    let people = [0];
    const seated = async (): Promise<boolean> => {
      const table = await this.visit(ticket.key);
      if (table) people = peopleAt(table);
      return table?.people[seat] === this.me.toBase58();
    };
    await this.surely('join', seated, () => this.moves.join(this.me, ticket, seat, salt, people));
  }

  /** Whoever opened the table asks for the shuffle, and the clock starts. */
  async deal(): Promise<void> {
    const key = this.current();
    // Somebody may sit down at the very last moment, so the list of people is read again before every try.
    let people = [0];
    const begun = async (): Promise<boolean> => {
      const table = await this.visit(key);
      if (table) people = peopleAt(table);
      return (table?.phase ?? PHASE.seated) > PHASE.seated;
    };
    await this.surely('deal', begun, () => this.moves.deal(this.me, key, people));
  }

  /** Sends until it has worked. A lost answer may hide a success, and asking twice would only be refused, so it looks first. */
  private async surely(name: string, done: () => Promise<boolean>, build: () => Promise<TransactionInstruction[]>): Promise<void> {
    const until = Date.now() + PATIENCE_MS;
    for (let tries = 1; !(await done().catch(() => false)); tries += 1) {
      try {
        await this.onRollup(name, await build());
        return;
      } catch (error) {
        if (await done().catch(() => false)) return;
        const code = error instanceof Refused ? error.code : '';
        if (tries === TRIES || Date.now() > until || FINAL.includes(code)) throw error;
        if (code === 'BarFull') await this.sweep().catch(() => undefined); // The next try says it if there's still no room.
        else await pause(400 * tries);
      }
    }
  }

  private sitAt(ticket: Ticket): void {
    this.ticket = ticket;
    this.state = null;
    this.witness = Witness.at(ticket.key.toBase58());
    // Remembered before anything is sent: if the answer gets lost, a reload can still find the table.
    keep.set(LAST_TABLE, written(ticket));
  }

  /** This browser's own 32 random bytes for the shuffle. The same ones every try, or an honest deal would look wrong. */
  private promise(): Uint8Array {
    const salt = this.witness.salt ?? newSalt();
    this.witness.sent(salt);
    return salt;
  }

  /** The table this browser left behind, or the one asked about, if you have a seat there and still some use for it. */
  async unfinished(asked?: Ticket): Promise<Unfinished | null> {
    const saved = asked ? written(asked) : keep.get(LAST_TABLE);
    const ticket = saved ? ticketFrom(saved) : null;
    const table = ticket && (await this.visit(ticket.key));
    const mine = table ? table.people.indexOf(this.me.toBase58()) : -1;
    if (!ticket || !table || mine < 0 || table.collected[mine]) {
      if (saved && keep.get(LAST_TABLE) === saved) keep.drop(LAST_TABLE);
      return null;
    }
    const info = await (await this.signIn()).getAccountInfo(handPda(ticket.key, mine));
    const hand = info?.data.length ? decodeHand(this.program, info.data) : null;
    return { ticket, table: fromChair(table, mine), hand: hand?.round ? hand : null };
  }

  /** Goes back to a table found by `unfinished`. Kept apart, because the visitor may have sat down elsewhere meanwhile. */
  resume({ ticket, table }: Unfinished): void {
    this.sitAt(ticket);
    this.state = table;
  }

  /** Any table, as the program sees it, or null if there is none. */
  async visit(key: PublicKey): Promise<TableState | null> {
    const info = await (await this.signIn()).getAccountInfo(key);
    return this.read(info);
  }

  private read(info: AccountInfo<Buffer> | null): TableState | null {
    if (!info?.owner.equals(PROGRAM_ID) || !info.data.length) return null;
    try {
      return decodeTable(this.program, info.data);
    } catch {
      return null; // Written by an older version of the program. It can't be played on, and must not keep anyone from a new game.
    }
  }

  play(mask: number): Promise<string> {
    return this.move('play', (key, seat) => this.moves.play(this.me, key, seat, mask));
  }

  call(): Promise<string> {
    return this.move('call', (key, seat) => this.moves.call(this.me, key, seat));
  }

  /** For somebody the table had stopped waiting for. */
  back(): Promise<string> {
    return this.move('back', (key, seat) => this.moves.back(this.me, key, seat));
  }

  tick(): Promise<string> {
    const { state } = this;
    if (!state) throw new Told('Take a seat first.');
    return this.move('tick', (key) => this.moves.tick(key, peopleAt(state).map((seat) => realSeat(state, seat))));
  }

  /** Puts the hats you won on your rack. False if the table was cleared away before you did. */
  async collect(): Promise<boolean> {
    const { ticket } = this;
    const key = this.current();
    const chair = this.state?.chair ?? 0;
    let gone = false;
    const settled = async (): Promise<boolean> => {
      const table = await this.visit(key);
      gone = table === null;
      return table?.collected[chair] ?? true;
    };
    await this.surely('collect', settled, async () => [await this.moves.collect(this.me, key)]);
    this.forget(ticket);
    return !gone;
  }

  /** Not to be found again by `unfinished`, unless another table has taken its place meanwhile. */
  forget(ticket = this.ticket): void {
    if (ticket && keep.get(LAST_TABLE) === written(ticket)) keep.drop(LAST_TABLE);
  }

  /** Clears away tables that nobody needs any more, whoever they belonged to. Says how many were found. */
  async sweep(): Promise<number> {
    const old = await leftovers(await this.signIn(), this.program, tableNow());
    await Promise.allSettled(old.map(async ({ key, table }) => this.onRollup('clear', [await this.moves.clear(key, peopleAt(table))])));
    return old.length;
  }

  /** Clears a table away early. Anyone may ask, and nothing happens while somebody might still need it. */
  async clear(key: PublicKey): Promise<void> {
    const table = await this.visit(key);
    if (table) await this.onRollup('clear', [await this.moves.clear(key, peopleAt(table))]);
  }

  async trophies(): Promise<Trophies> {
    const info = await (await this.signIn()).getAccountInfo(regularPda(this.me));
    return info?.owner.equals(PROGRAM_ID) && info.data.length ? decodeTrophies(info.data) : { hats: [0, 0, 0, 0], games: 0, wins: 0 };
  }

  private async move(name: string, build: (key: PublicKey, seat: number) => Promise<TransactionInstruction>): Promise<string> {
    return this.onRollup(name, [await build(this.current(), this.state?.chair ?? 0)]);
  }

  private async onRollup(name: string, instructions: TransactionInstruction[]): Promise<string> {
    return send({ connection: await this.signIn(), signer: this.key, instructions, name });
  }

  private current(): PublicKey {
    if (!this.ticket) throw new Told('Take a seat first.');
    return this.ticket.key;
  }

  /** Live updates by websocket, with a slow poll underneath in case the socket drops. */
  watch(chair: number, watcher: Watcher): void {
    if (!this.rollup) throw new Told('Not signed in to the rollup.');
    this.stop?.();
    const key = this.current();
    this.stop = watchAccounts(this.rollup, [handPda(key, chair), key], (which, data) => {
      if (which === 0) {
        const mine = decodeHand(this.program, data);
        this.witness.sawHand(mine);
        return watcher.hand(mine);
      }
      this.state = fromChair(decodeTable(this.program, data), chair);
      this.witness.sawTable(this.state);
      watcher.table(this.state);
    });
  }

  unwatch(): void {
    this.stop?.();
    this.stop = null;
  }

  /** Really asks the rollup for an account. It answers null for anything this key may not read. */
  async peek(account: PublicKey): Promise<AccountInfo<Buffer> | null> {
    return (await this.signIn()).getAccountInfo(account);
  }
}
