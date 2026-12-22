import type { Program } from '@coral-xyz/anchor';
import { type AccountInfo, Connection, type Keypair, PublicKey } from '@solana/web3.js';
import { BASE_RPC, CARD_MINTS, HAT_MINTS, LOOKUP_TABLE, PROGRAM_ID, SPARE_RPC } from './config';
import { keep } from './keep';
import { handPda, tablePda, tokenAccount } from './pdas';
import { Moves, openProgram } from './program';
import { openRollup } from './rollup';
import { send } from './send';
import { sturdyFetch, Told } from './sturdy';
import { decodeHand, decodeTable, type HandState, PHASE, type TableState } from './state';
import { Witness } from './witness';

const POLL_MS = 500;
const LAST_TABLE = 'animal-spirits.table';
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export interface Watcher {
  table(state: TableState): void;
  hand(state: HandState): void;
}

/** A game this browser left behind. */
export interface Unfinished { key: PublicKey; table: TableState; hand: HandState }

/** One person's seat at the bar: Solana for the money, the private rollup for the cards. */
export class Game {
  readonly base = new Connection(BASE_RPC, { commitment: 'confirmed', disableRetryOnRateLimit: true, fetch: sturdyFetch([BASE_RPC, SPARE_RPC]) as never });
  private readonly program: Program = openProgram(this.base);
  private readonly moves = new Moves(this.program);
  private rollup: Connection | null = null;
  private signedIn: Promise<Connection> | null = null;
  private stop: (() => void) | null = null;
  table: PublicKey | null = null;
  state: TableState | null = null;
  /** This browser's own notes on the game, for checking the deal afterwards. */
  witness = Witness.at('');

  constructor(readonly key: Keypair) {}

  get host(): PublicKey {
    return this.key.publicKey;
  }

  /** Can run early, so the sign-in is done before anyone presses a button. */
  signIn(): Promise<Connection> {
    this.signedIn ??= openRollup(this.key).then((rollup) => (this.rollup = rollup)).catch((error: unknown) => {
      this.signedIn = null;
      throw error;
    });
    return this.signedIn;
  }

  /** One Solana transaction: the starter case, the buy-in, the table, and handing it to the rollup. */
  async sitDown(animals: number[]): Promise<PublicKey> {
    const nonce = BigInt(Date.now());
    const table = tablePda(this.host, nonce);
    const instructions = await Promise.all([
      this.moves.starter(this.host), this.moves.sit(this.host, this.host, nonce, animals), this.moves.handOver(this.host, nonce),
    ]);
    const lookup = LOOKUP_TABLE ? (await this.base.getAddressLookupTable(LOOKUP_TABLE)).value : null;
    // Remembered before it is sent: if the answer gets lost, a reload can still find a game that has begun.
    keep.set(LAST_TABLE, table.toBase58());
    await send({ connection: this.base, signer: this.key, instructions, name: 'sit', layer: 'solana', units: 1_200_000, ...(lookup ? { lookup: [lookup] } : {}) });
    this.table = table;
    this.state = null;
    this.witness = Witness.at(table.toBase58());
    return table;
  }

  /** The table this browser left behind, if its game is still going or was never paid out. */
  async unfinished(): Promise<Unfinished | null> {
    const saved = keep.get(LAST_TABLE);
    if (!saved) return null;
    const key = new PublicKey(saved);
    const playing = await this.look(await this.signIn(), key);
    const found = playing?.hand ? playing : await this.look(this.base, key);
    if (!found) return null;
    const { table: state, hand } = found;
    if ((state.settled || !state.host.equals(this.host)) && keep.get(LAST_TABLE) === saved) keep.drop(LAST_TABLE);
    if (state.settled || !hand || !state.host.equals(this.host) || state.phase < PHASE.dealing) return null;
    return { key, table: state, hand };
  }

  /** Goes back to a game found by `unfinished`. Kept apart, because the visitor may have sat down elsewhere meanwhile. */
  resume({ key, table }: Unfinished): void {
    this.table = key;
    this.state = table;
    this.witness = Witness.at(key.toBase58());
  }

  /** A table and its host's hand on one layer. While the rollup is playing it, Solana holds only a stale copy. */
  private async look(layer: Connection, key: PublicKey): Promise<{ table: TableState; hand: HandState | null } | null> {
    const [table, hand] = await layer.getMultipleAccountsInfo([key, handPda(key)]);
    if (!table?.owner.equals(PROGRAM_ID) || !table.data.length) return null;
    return { table: decodeTable(this.program, table.data), hand: hand?.data.length ? decodeHand(this.program, hand.data) : null };
  }

  /** Locks the secrets, adds this browser's own 32 random bytes, and starts the clock. */
  async start(): Promise<void> {
    const rollup = await this.signIn();
    const table = this.current();
    await this.untilThere(rollup, table);
    const salt = crypto.getRandomValues(new Uint8Array(32));
    this.witness.sent(salt);
    await this.onRollup('start', this.moves.start(this.host, table, salt));
  }

  /** The rollup copies a new account in on its first read, which can take a moment. */
  private async untilThere(rollup: Connection, table: PublicKey): Promise<void> {
    for (let tries = 0; tries < 40; tries += 1) {
      const info = await rollup.getAccountInfo(table).catch(() => null);
      if (info?.owner.equals(PROGRAM_ID)) return;
      await pause(250);
    }
    throw new Told('The private rollup has not picked up the table yet.');
  }

  play(mask: number): Promise<string> {
    return this.onRollup('play', this.moves.play(this.host, this.current(), mask));
  }

  call(): Promise<string> {
    return this.onRollup('call', this.moves.call(this.host, this.current()));
  }

  tick(): Promise<string> {
    return this.onRollup('tick', this.moves.tick(this.current()));
  }

  /** Sends the result to Solana, waits for it to land, then the vault pays. */
  async cashOut(): Promise<string> {
    const table = this.current();
    let home = await this.look(this.base, table);
    if (!home) await this.onRollup('close_table', this.moves.closeTable(this.host, table));
    for (let tries = 0; tries < 60 && home?.table.phase !== PHASE.over; tries += 1) {
      await pause(700);
      home = await this.look(this.base, table);
    }
    if (home?.table.settled) return this.alreadyPaid(table);
    const settle = await this.moves.settle(this.host, this.host, table);
    const signature = await send({ connection: this.base, signer: this.key, instructions: [settle], name: 'settle', layer: 'solana', units: 600_000 });
    keep.drop(LAST_TABLE);
    return signature;
  }

  /** An earlier try did land, but its answer got lost. The payout is the table's last transaction. */
  private async alreadyPaid(table: PublicKey): Promise<string> {
    const [last] = await this.base.getSignaturesForAddress(table, { limit: 1 });
    if (!last) throw new Told('The vault has paid, but Solana is slow to show it.');
    keep.drop(LAST_TABLE);
    return last.signature;
  }

  private async onRollup(name: string, instruction: Promise<Parameters<typeof send>[0]['instructions'][number]>): Promise<string> {
    const connection = await this.signIn();
    return send({ connection, signer: this.key, instructions: [await instruction], name, layer: 'rollup', units: 600_000 });
  }

  private current(): PublicKey {
    if (!this.table) throw new Told('Take a seat first.');
    return this.table;
  }

  /** Live updates by websocket, with a slow poll underneath in case the socket drops. */
  watch(watcher: Watcher): void {
    const { rollup } = this;
    const table = this.current();
    if (!rollup) throw new Told('Not signed in to the rollup.');
    this.stop?.();
    const hand = handPda(table);
    const seen = new Map<string, string>();
    const newest = new Map<string, number>();
    let listening = true;
    const take = (key: PublicKey, info: AccountInfo<Buffer> | null, slot: number) => {
      // A poll that was already on its way must not speak up after the game has moved on.
      if (!listening || !info || info.data.length === 0) return;
      // The socket and the poll race each other. An answer from an older block must not undo a newer one.
      if (slot < (newest.get(key.toBase58()) ?? 0)) return;
      newest.set(key.toBase58(), slot);
      const print = info.data.toString('base64');
      if (seen.get(key.toBase58()) === print) return;
      seen.set(key.toBase58(), print);
      if (key.equals(hand)) {
        const mine = decodeHand(this.program, info.data);
        this.witness.sawHand(mine);
        return watcher.hand(mine);
      }
      this.state = decodeTable(this.program, info.data);
      this.witness.sawTable(this.state);
      watcher.table(this.state);
    };
    const keys = [hand, table];
    const ids = keys.map((key) => rollup.onAccountChange(key, (info, { slot }) => take(key, info, slot), { commitment: 'confirmed' }));
    const poll = setInterval(() => {
      void rollup.getMultipleAccountsInfoAndContext(keys, 'confirmed')
        .then(({ context, value }) => value.forEach((info, index) => take(keys[index] as PublicKey, info, context.slot))).catch(() => undefined);
    }, POLL_MS);
    this.stop = () => {
      listening = false;
      clearInterval(poll);
      ids.forEach((id) => void rollup.removeAccountChangeListener(id).catch(() => undefined));
      this.stop = null;
    };
  }

  unwatch(): void {
    this.stop?.();
  }

  /** Really asks the rollup for an account. It answers null for anything this key may not read. */
  async peek(account: PublicKey): Promise<AccountInfo<Buffer> | null> {
    return (await this.signIn()).getAccountInfo(account);
  }

  /** Card tokens and hats this key holds, in the tokens' smallest units. */
  async holdings(): Promise<{ cards: bigint[]; hats: number[] }> {
    const accounts = [...CARD_MINTS, ...HAT_MINTS].map((mint) => tokenAccount(this.host, mint));
    const infos = await this.base.getMultipleAccountsInfo(accounts);
    const amounts = infos.map((info) => (info ? info.data.readBigUInt64LE(64) : 0n));
    return { cards: amounts.slice(0, CARD_MINTS.length), hats: amounts.slice(CARD_MINTS.length).map(Number) };
  }
}
