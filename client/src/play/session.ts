import { Game, type Unfinished } from '../chain/game';
import { guestKey } from '../chain/key';
import { sealedPda } from '../chain/pdas';
import { PHASE, type TableState } from '../chain/state';
import { explain } from '../chain/sturdy';
import { tableNow } from '../chain/time';
import type { Verdict } from '../chain/witness';
import { ANIMALS, type Animal, type Bar, type Player, type Seat } from '../scene/types';
import { Director } from './director';
import { fundGuest } from './faucet';
import { blank, type PeekResult, useScreen } from './store';

/** The randomness usually takes a second or two. */
const SHUFFLE_MS = 30_000;
/** A peek must not hold up your turn. */
const PEEK_MS = 4000;
const STAMP_MS = 2400;

/** Joins the chain, the bar and the screen. One instance per page. */
export class Session {
  private game = new Game(guestKey());
  private hats: Animal[] = [];
  private poke: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private satDown = 0;
  private purse: Promise<void> | null = null;
  private left: Promise<Unfinished | null> | null = null;
  private closed = false;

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
    // Looked for at once: someone quick may take a seat before the bar is open, and must not lose the game they left.
    this.left = this.game.unfinished();
    this.left.catch(() => undefined);
    await this.bar.ready.catch(() => undefined);
    await this.readHats().catch(() => undefined);
    await this.comeBack().catch(() => undefined);
  }

  /** A refresh in the middle of a game puts you back in your chair. */
  private async comeBack(): Promise<void> {
    const left = await this.left;
    if (left && ['lobby', 'pick'].includes(this.screen.stage)) await this.rejoin(left);
  }

  private async rejoin(left: Unfinished): Promise<void> {
    this.left = null;
    this.game.resume(left);
    const animals = left.table.animals.map((index) => ANIMALS[index] as Animal);
    this.screen.set({ ...blank(), animals, stage: 'seating', step: 'Finding your old chair' });
    await this.bar.ready;
    if (this.closed) return;
    this.screen.set({ stage: 'playing' });
    await this.bar.seat(this.players(animals));
    await this.bar.view('seat');
    this.follow((director) => director.rejoin(left.table, left.hand));
  }

  /** Done while the visitor chooses an animal. If it fails, sitting down tries again and says why. */
  prepare(): void {
    void this.game.signIn().catch(() => undefined);
    void this.fillPurse().catch(() => undefined);
  }

  private fillPurse(): Promise<void> {
    this.purse ??= fundGuest(this.game).finally(() => (this.purse = null));
    return this.purse;
  }

  private players(animals: Animal[]): [Player, Player, Player, Player] {
    return animals.map((animal, seat): Player => ({ animal, hats: seat === 0 ? this.hats : [] })) as [Player, Player, Player, Player];
  }

  private async readHats(): Promise<void> {
    const { hats } = await this.game.holdings();
    this.hats = hats.flatMap((count, index) => Array.from({ length: Math.min(count, 3) }, () => ANIMALS[index] as Animal));
  }

  async takeSeat(mine: Animal): Promise<void> {
    if (this.closed) return;
    const others = (['swan', 'bear', 'bull', 'crab'] as Animal[]).filter((animal) => animal !== mine);
    const animals = [mine, ...others];
    const { screen } = this;
    screen.set({ ...blank(), stage: 'seating', animals, step: 'Finding you a chair' });
    this.bar.setSpeed(1);
    try {
      const left = await this.left?.catch(() => this.game.unfinished());
      if (this.closed) return;
      if (left) return await this.rejoin(left);
      const walkIn = this.bar.seat(this.players(animals)).then(() => this.bar.view('seat'));
      walkIn.catch(() => undefined); // Waited for below. Until then, an earlier failure is the one to report.
      // Whatever can fail for free goes first. Nothing is spent until the bar is open and the rollup has let us in.
      await Promise.all([this.bar.ready, this.game.signIn(), this.fillPurse()]);
      if (this.closed) return;
      screen.set({ step: 'Buying in on Solana: five cards, five devnet tokens' });
      await this.game.sitDown(animals.map((animal) => ANIMALS.indexOf(animal)));
      screen.set({ step: 'The dealer is shuffling where nobody can look' });
      await Promise.all([this.game.start(), walkIn]);
      this.follow();
    } catch (error) {
      if (this.closed) return;
      this.game.signOut();
      // The start may have worked without telling us, so look for a live game before buying another table.
      this.left = this.game.unfinished();
      this.left.catch(() => undefined);
      screen.set({ stage: 'error', problem: explain(error) });
    }
  }

  private follow(begin?: (director: Director) => Promise<void>): void {
    if (this.closed) return;
    const director = new Director(this.bar, (table) => void this.finish(table));
    if (begin) void begin(director);
    this.game.watch({ table: (table) => director.take(table), hand: (hand) => director.takeHand(hand) });
    this.screen.set({ stage: 'playing', step: '' });
    this.satDown = Date.now();
    this.poke = setInterval(() => this.keepMoving(), 2000);
  }

  /** If the crank ever stalls, the page ticks the table itself. Anyone is allowed to. */
  private keepMoving(): void {
    const table = this.game.state;
    const shuffling = !table || table.phase < PHASE.dealing;
    if (shuffling && Date.now() - this.satDown > SHUFFLE_MS) {
      this.dispose();
      this.screen.set({ stage: 'error', problem: 'The random number for this shuffle never arrived. Try a new table.' });
      return;
    }
    const late = table && tableNow() - table.nextAt > 4;
    if (!late || table.phase === PHASE.over || this.ticking) return;
    this.ticking = true;
    void this.game.tick().catch(() => undefined).finally(() => (this.ticking = false));
  }

  /** Compares a finished game with the notes this browser kept. */
  readonly judge = (end: TableState): Verdict => this.game.witness.judge(end);

  /** For good: the page can't show a game any more. */
  close(): void {
    this.closed = true;
    this.dispose();
  }

  private dispose(): void {
    if (this.poke) clearInterval(this.poke);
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

  /** Really asks the rollup for the account that holds every hidden card. */
  async peek(seat: Seat): Promise<void> {
    const { stage, alive, leaning, set } = this.screen;
    const table = this.game.table;
    if (stage !== 'playing' || leaning || seat === 0 || !alive[seat] || !table) return;
    set({ leaning: true });
    try {
      let asked: Promise<PeekResult> | undefined;
      // The camera waits for whatever is happening at the table, so the words wait for the camera.
      await this.bar.peek(seat, () => {
        set({ peeking: seat, peekResult: null });
        const late = new Promise<PeekResult>((done) => setTimeout(() => done('no answer'), PEEK_MS));
        asked = Promise.race([late, this.game.peek(sealedPda(table)).then((account): PeekResult => (account ? 'readable' : 'null'), (): PeekResult => 'no answer')]);
      });
      set({ peekResult: (await asked) ?? 'no answer' });
      await stampSeen();
      set({ peeking: null, peekResult: null });
      await this.bar.unpeek();
    } finally {
      set({ leaning: false, peeking: null, peekResult: null });
    }
  }

  private async finish(table: TableState): Promise<void> {
    if (this.closed) return; // Unpaid for now. The next visit finds the table and pays.
    if (this.poke) clearInterval(this.poke);
    this.game.unwatch();
    this.screen.set({ stage: 'over', payout: 'paying', table });
    try {
      const signature = await this.game.cashOut();
      this.screen.set({ payout: 'paid', payoutTx: signature });
      // The money has arrived. Not being able to count hats doesn't change that.
      await this.readHats().catch(() => undefined);
    } catch {
      this.screen.set({ payout: 'failed' });
    }
  }

  async retryPayout(): Promise<void> {
    const { table } = this.screen;
    if (!table) return;
    this.screen.set({ payout: 'paying' });
    // The likeliest reason is an empty purse, so top it up first. If that fails too, the payout itself will say so.
    await this.fillPurse().catch(() => undefined);
    await this.finish(table);
  }

  again(): void {
    this.bar.setSpeed(1);
    void this.bar.view('lobby');
    this.screen.set({ stage: 'pick' });
  }
}

/** Long enough to read the stamp, or until the next click or tap. A stray tap on a phone shouldn't cost you your turn. */
function stampSeen(): Promise<void> {
  return new Promise((done) => {
    const target = typeof window === 'undefined' ? null : window;
    const finish = (): void => {
      clearTimeout(timer);
      target?.removeEventListener('pointerdown', finish);
      done();
    };
    const timer = setTimeout(finish, STAMP_MS);
    target?.addEventListener('pointerdown', finish);
  });
}
