import { Game, GONE, type Unfinished } from '../chain/game';
import { guestKey } from '../chain/key';
import { tablePda } from '../chain/pdas';
import { fromChair, PHASE, type TableState } from '../chain/state';
import { explain, ROLLUP_BUSY, Told } from '../chain/sturdy';
import { type Ticket, ticketFrom, written } from '../chain/ticket';
import type { Verdict } from '../chain/witness';
import { ANIMALS, type Animal, type Bar, type Player, type Seat } from '../scene/types';
import { Director } from './director';
import { askedFor, hideInvite, showInvite } from './invite';
import { Lookout } from './lookout';
import { peekAt } from './peeking';
import { blank, type Company, type Screen, useScreen } from './store';
import { animalAt } from './words';

const NEXT_TABLE_MS = 3 * 60_000;
const ASK_AGAIN_MS = 1500;
const HATS_WORN = 3;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

const STARTED = 'That game has already started. Ask your friend for a link to the next one.';
const BROKEN = 'That link is incomplete. Ask your friend to send it again.';
const FULL = 'Friends are already playing all four animals at that table.';
const NO_NEXT_TABLE = 'Your friend hasn’t opened another table. Ask them for a new link.';

/** Why nobody new can sit down at a table, or null if they can. */
function refusal(table: TableState | null): string | null {
  if (!table || table.phase === PHASE.over) return GONE;
  if (table.phase !== PHASE.seated) return STARTED;
  return table.people.every(Boolean) ? FULL : null;
}

/** A chair to take: the animals as seen from it, and how to get it on the rollup. */
interface Chair { animals: Animal[]; seat: number; step: string; take(): Promise<unknown>; thenDeal?: boolean }

/** Joins the chain, the bar and the screen. One instance per page. */
export class Session {
  private game = new Game(guestKey());
  private worn: Animal[] = [];
  private left: Promise<Unfinished | null> | null = null;
  private closed = false;
  private director: Director | null = null;
  private lookout: Lookout | null = null;
  private racked: Promise<void> = Promise.resolve();
  /** What the link that brought the visitor here says. */
  private invited: Ticket | null = null;
  /** What to try again after it failed. */
  private failed: Chair | null = null;
  /** Goes up whenever the visitor walks away, so whatever was still on its way for them stops. */
  private visit = 0;

  constructor(private readonly bar: Bar) {
    bar.onCard((index) => this.toggle(index));
    bar.onRival((seat) => void this.peek(seat));
  }

  private get screen() {
    return useScreen.getState();
  }

  /** Quietly done while the visitor reads the front page. */
  async warmUp(): Promise<void> {
    void this.game.signIn().catch(() => undefined);
    this.racked = this.readTrophies().catch(() => undefined);
    const asked = askedFor();
    if (asked !== null) return this.arrive(asked);
    // Looked for at once: someone quick may take a seat before the bar is open, and must not lose the game they left.
    this.left = this.game.unfinished();
    this.left.catch(() => undefined);
    await this.bar.ready.catch(() => undefined);
    await this.racked;
    await this.comeBack().catch(() => undefined);
  }

  /** Somebody opened a link to a table: back into their own chair, or to choosing an animal, or told why neither works. */
  private async arrive(asked: string): Promise<void> {
    const { visit } = this;
    const ticket = ticketFrom(asked);
    if (!ticket) return this.fail(BROKEN, true);
    this.screen.set({ stage: 'seating', company: 'invited', step: 'Looking for your friend’s table' });
    try {
      const table = await this.game.visit(ticket.key);
      if (this.closed || visit !== this.visit) return;
      const mine = table?.people.includes(this.game.me.toBase58()) ? await this.game.unfinished(ticket) : null;
      if (mine) return await this.rejoin(mine);
      const no = refusal(table);
      if (no) return this.fail(no, true);
      this.invited = ticket;
      this.screen.set({ stage: 'pick', invite: table });
    } catch (error) {
      if (visit === this.visit) this.fail(explain(error));
    }
  }

  /** A refresh in the middle of a game puts you back in your chair. */
  private async comeBack(): Promise<void> {
    const left = await this.left;
    if (left && ['lobby', 'pick'].includes(this.screen.stage)) await this.rejoin(left);
  }

  private async rejoin(left: Unfinished): Promise<void> {
    this.left = null;
    const { visit } = this;
    this.game.resume(left);
    const { table, hand, ticket } = left;
    const animals = table.animals.map(animalAt);
    const friendly = table.phase === PHASE.seated || table.people.filter(Boolean).length > 1;
    this.screen.set({ ...blank(), animals, table, company: friendly ? 'friends' : 'house', stage: 'seating', step: 'Finding your old chair' });
    await Promise.all([this.bar.ready, this.racked]);
    await this.bar.seat(this.players(animals));
    await this.bar.view('seat');
    if (this.closed || visit !== this.visit) return;
    if (friendly) this.screen.set({ link: showInvite(written(ticket)) });
    this.follow(table, hand ? (director) => director.rejoin(table, hand) : undefined);
  }

  /** Done while the visitor chooses an animal. If it fails, sitting down tries again and says why. */
  prepare(): void {
    void this.game.signIn().catch(() => undefined);
  }

  private players(animals: Animal[]): [Player, Player, Player, Player] {
    return animals.map((animal, seat): Player => ({ animal, hats: seat === 0 ? this.worn : [] })) as [Player, Player, Player, Player];
  }

  private async readTrophies(): Promise<void> {
    const { hats, games, wins } = await this.game.trophies();
    this.worn = hats.flatMap((count, index) => Array.from({ length: Math.min(count, HATS_WORN) }, () => animalAt(index)));
    this.screen.set({ record: { games, wins } });
  }

  async takeSeat(mine: Animal): Promise<void> {
    const { company, invite } = this.screen;
    if (company === 'invited' && !invite) return; // Still looking for that table. It will say what's possible.
    if (invite && this.invited) return this.sitDown(this.chairAt(this.invited, invite, invite.animals.indexOf(ANIMALS.indexOf(mine))));
    const others = (['swan', 'bear', 'bull', 'crab'] as Animal[]).filter((animal) => animal !== mine);
    const animals = [mine, ...others];
    const take = (): Promise<unknown> => this.game.open(animals.map((animal) => ANIMALS.indexOf(animal)));
    return this.sitDown({ animals, seat: 0, step: 'Opening a table on the private rollup', take, thenDeal: company === 'house' });
  }

  private chairAt(ticket: Ticket, table: TableState, seat: number): Chair {
    const take = (): Promise<unknown> => this.game.join(ticket, seat);
    return { animals: fromChair(table, seat).animals.map(animalAt), seat, step: 'Sitting down at your friend’s table', take };
  }

  private async sitDown(chair: Chair): Promise<void> {
    if (this.closed) return;
    const { animals, seat, step, take, thenDeal } = chair;
    const visit = ++this.visit;
    const gone = (): boolean => this.closed || visit !== this.visit;
    this.screen.set({ ...blank(), stage: 'seating', animals, step: 'Finding you a chair' });
    this.bar.setSpeed(1);
    try {
      const left = await this.left?.catch(() => this.game.unfinished());
      if (gone()) return;
      if (left && thenDeal && left.table.phase !== PHASE.seated) return await this.rejoin(left);
      const walkIn = this.racked.then(() => this.bar.seat(this.players(animals))).then(() => this.bar.view('seat'));
      walkIn.catch(() => undefined); // Waited for below. Until then, an earlier failure is the one to report.
      await Promise.all([this.bar.ready, this.game.signIn()]);
      if (gone()) return;
      this.screen.set({ step });
      await take();
      if (gone()) return;
      if (thenDeal) this.screen.set({ step: 'The dealer is shuffling where nobody can look' });
      await Promise.all([thenDeal && this.game.deal(), walkIn]);
      if (gone()) return;
      if (!thenDeal && this.game.ticket) this.screen.set({ link: showInvite(written(this.game.ticket)) });
      this.sit(seat, thenDeal ? 'playing' : 'waiting');
    } catch (error) {
      if (gone()) return;
      this.game.signOut();
      // It may have worked without telling us, so look for a live game before opening another table.
      this.failed = chair;
      this.fail(explain(error));
    }
  }

  private follow(table: TableState, begin?: (director: Director) => Promise<void>): void {
    this.sit(table.chair, table.phase === PHASE.seated ? 'waiting' : 'playing', begin);
  }

  private sit(chair: number, stage: 'waiting' | 'playing', begin?: (director: Director) => Promise<void>): void {
    if (this.closed) return;
    this.dispose();
    const director = new Director(this.bar, (table) => void this.finish(table));
    this.director = director;
    if (begin) void begin(director);
    [this.failed, this.left] = [null, null];
    this.screen.set({ stage, step: '' });
    this.game.watch(chair, {
      table: (table) => {
        if (table.phase !== PHASE.seated) this.dealtIn();
        director.take(table);
        // Not left until the picture has caught up: a hidden page draws slowly, and the table is cleared after five minutes.
        if (table.phase === PHASE.over && this.screen.hats === 'none') void this.collect();
      },
      hand: (hand) => director.takeHand(hand),
    });
    this.lookout = new Lookout(this.game, (problem, final) => this.giveUp(problem, final));
  }

  /** Whoever opened the table has dealt. */
  private dealtIn(): void {
    if (this.screen.stage !== 'waiting') return;
    this.lookout?.dealtIn();
    this.screen.set({ stage: 'playing', problem: null });
  }

  /** In the waiting room, for whoever opened the table. */
  async deal(): Promise<void> {
    if (this.screen.sending) return;
    const { visit } = this;
    this.screen.set({ sending: true, problem: null });
    const problem = await this.game.deal().then(() => null, explain);
    if (visit === this.visit) this.screen.set({ sending: false, problem });
  }

  /** Any touch or key shows that somebody is here. */
  here(): void {
    if (this.screen.stage === 'playing') this.lookout?.here();
  }

  private giveUp(problem: string, final: boolean): void {
    this.dispose();
    if (final) this.game.forget();
    this.fail(problem, final);
  }

  /** `final` when this table can't work any more, so trying again means a table of your own. */
  private fail(problem: string, final = false): void {
    if (this.closed) return;
    if (final) hideInvite();
    const { company } = this.screen;
    this.screen.set({ stage: 'error', problem, invite: null, company: final && company === 'invited' ? 'friends' : company });
  }

  /** Back to the table if there still is one, or else the same thing again. */
  async retry(): Promise<void> {
    const { company } = this.screen;
    const asked = company === 'invited' ? askedFor() : null;
    if (asked !== null) return this.arrive(asked);
    const { visit, failed } = this;
    this.screen.set({ stage: 'seating', step: 'Looking for your table' });
    const left = await this.game.unfinished().catch(() => undefined);
    if (this.closed || visit !== this.visit) return;
    if (left) return this.rejoin(left);
    if (failed) return this.sitDown(failed);
    if (left === undefined) return this.fail(ROLLUP_BUSY); // There may be a game waiting, so don't offer another yet.
    this.again(company === 'invited' ? 'friends' : company);
  }

  /** Compares a finished game with the notes this browser kept. */
  readonly judge = (end: TableState): Verdict => this.game.witness.judge(end);

  /** For good: the page can't show a game any more. */
  close(): void {
    this.closed = true;
    this.dispose();
  }

  private dispose(): void {
    this.lookout?.stop();
    this.director?.stop();
    this.game.unwatch();
  }

  toggle(index: number): void {
    const { yourMove, selected, sending, hand, set } = this.screen;
    if (!yourMove || sending || !hand || !((hand.left >> index) & 1)) return;
    const next = selected.includes(index) ? selected.filter((card) => card !== index) : [...selected, index].slice(-2);
    set({ selected: next });
    this.bar.setSelected(next);
  }

  play(): Promise<void> {
    const mask = this.screen.selected.reduce((bits, card) => bits | (1 << card), 0);
    return mask ? this.move(() => this.game.play(mask)) : Promise.resolve();
  }

  call(): Promise<void> {
    return this.move(() => this.game.call());
  }

  private async move(act: () => Promise<string>): Promise<void> {
    const { sending, leaning, yourMove, table, set } = this.screen;
    // The tap that ends a peek must not also press the button that appears under it.
    if (sending || !yourMove || leaning) return;
    set({ sending: true, problem: null });
    try {
      await act();
      // The move counts. If the table hasn't caught up yet, this turn is still over.
      if (this.screen.table === table) set({ yourMove: false });
    } catch (error) {
      set({ problem: explain(error) });
    } finally {
      set({ sending: false });
    }
  }

  peek(seat: Seat): Promise<void> {
    return peekAt(this.game, this.bar, seat);
  }

  private async finish(table: TableState): Promise<void> {
    if (this.closed) return; // The hats stay at the table for a few minutes. The next visit picks them up.
    this.dispose();
    hideInvite(); // A reload from here would only find a table that's over.
    this.screen.set({ stage: 'over', table });
    if (this.screen.hats === 'none') await this.collect();
  }

  async collect(): Promise<void> {
    const { visit } = this;
    const tell = (change: Partial<Screen>): void => { if (visit === this.visit) this.screen.set(change); };
    tell({ hats: 'collecting' });
    try {
      const kept = await this.game.collect();
      if (kept) await this.readTrophies();
      tell({ hats: kept ? 'kept' : 'gone' });
    } catch {
      tell({ hats: 'failed' });
    }
  }

  /** The same people again. The next table's address follows from this one's, so nobody has to send a new link. */
  rematch(): Promise<void> {
    const last = this.screen.table;
    const code = this.game.ticket?.code; // The link your friends already have opens the next table too.
    if (!last || !code) return Promise.resolve();
    hideInvite();
    this.screen.set({ company: 'friends' });
    const nonce = last.nonce + 1n;
    if (last.chair === 0) {
      return this.sitDown({ animals: last.animals.map(animalAt), seat: 0, step: 'Opening the next table', take: () => this.game.open(last.animals, nonce, code) });
    }
    const ticket = { key: tablePda(last.host, nonce), code };
    const chair = this.chairAt(ticket, fromChair(last, 0), last.chair);
    const take = async (): Promise<void> => {
      await this.nextTable(ticket);
      // From here on it's like any other link: if the chair is taken or they have dealt, trying again says so.
      showInvite(written(ticket));
      this.screen.set({ company: 'invited' });
      await chair.take();
    };
    return this.sitDown({ ...chair, step: 'Waiting for your friend to open the next table', take });
  }

  private async nextTable({ key }: Ticket): Promise<void> {
    const { visit } = this;
    for (const until = Date.now() + NEXT_TABLE_MS; Date.now() < until && !this.closed; await pause(ASK_AGAIN_MS)) {
      const found = await this.game.visit(key).catch(() => null);
      if (visit !== this.visit) break;
      if (found) return;
    }
    throw new Told(NO_NEXT_TABLE);
  }

  /** Away from this table, to choose who to be at another one. */
  again(company: Company = 'house'): void {
    this.leave();
    this.screen.set({ stage: 'pick', company });
  }

  /** Back to the front page. */
  home(): void {
    this.leave();
    this.screen.set({ stage: 'lobby', company: 'house' });
  }

  private leave(): void {
    this.visit += 1;
    this.failed = null;
    this.dispose();
    hideInvite();
    this.bar.setSpeed(1);
    void this.bar.view('lobby');
    this.screen.set({ ...blank(), invite: null });
  }
}
