import { Game } from '../chain/game';
import { guestKey } from '../chain/key';
import { sealedPda } from '../chain/pdas';
import { PHASE, type TableState } from '../chain/state';
import { explain } from '../chain/sturdy';
import type { Verdict } from '../chain/witness';
import { ANIMALS, type Animal, type Bar, type Player, type Seat } from '../scene/types';
import { Director } from './director';
import { fundGuest } from './faucet';
import { blank, type PeekResult, useScreen } from './store';

/** The randomness usually takes a second or two. */
const SHUFFLE_MS = 30_000;
/** A peek must not hold up your turn. */
const PEEK_MS = 4000;

/** Joins the chain, the bar and the screen. One instance per page. */
export class Session {
  private game = new Game(guestKey());
  private hats: Animal[] = [];
  private poke: ReturnType<typeof setInterval> | null = null;
  private leaning = false;
  private ticking = false;
  private satDown = 0;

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
    await this.readHats().catch(() => undefined);
    await this.comeBack().catch(() => undefined);
  }

  /** A refresh in the middle of a game puts you back in your chair. */
  private async comeBack(): Promise<void> {
    const left = await this.game.unfinished();
    if (!left || !['lobby', 'pick'].includes(this.screen.stage)) return;
    this.game.resume(left);
    const animals = left.table.animals.map((index) => ANIMALS[index] as Animal);
    this.screen.set({ ...blank(), animals, stage: 'playing' });
    await this.bar.seat(this.players(animals));
    await this.bar.view('seat');
    this.follow((director) => director.rejoin(left.table, left.hand));
  }

  private players(animals: Animal[]): [Player, Player, Player, Player] {
    return animals.map((animal, seat): Player => ({ animal, hats: seat === 0 ? this.hats : [] })) as [Player, Player, Player, Player];
  }

  private async readHats(): Promise<void> {
    const { hats } = await this.game.holdings();
    this.hats = hats.flatMap((count, index) => Array.from({ length: Math.min(count, 3) }, () => ANIMALS[index] as Animal));
  }

  async takeSeat(mine: Animal): Promise<void> {
    const others = (['swan', 'bear', 'bull', 'crab'] as Animal[]).filter((animal) => animal !== mine);
    const animals = [mine, ...others];
    const { screen } = this;
    screen.set({ ...blank(), stage: 'seating', animals, step: 'Finding you a chair' });
    this.bar.setSpeed(1);
    try {
      const walkIn = this.bar.seat(this.players(animals)).then(() => this.bar.view('seat'));
      await fundGuest(this.game);
      screen.set({ step: 'Buying in on Solana: five cards, five devnet tokens' });
      await this.game.sitDown(animals.map((animal) => ANIMALS.indexOf(animal)));
      screen.set({ step: 'The dealer is shuffling where nobody can look' });
      await Promise.all([this.game.start(), walkIn]);
      this.follow();
    } catch (error) {
      screen.set({ stage: 'error', problem: explain(error) });
    }
  }

  private follow(begin?: (director: Director) => Promise<void>): void {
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
    const late = table && Date.now() / 1000 - table.nextAt > 4;
    if (!late || table.phase === PHASE.over || this.ticking) return;
    this.ticking = true;
    void this.game.tick().catch(() => undefined).finally(() => (this.ticking = false));
  }

  /** Compares a finished game with the notes this browser kept. */
  readonly judge = (end: TableState): Verdict => this.game.witness.judge(end);

  dispose(): void {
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
    const { sending, yourMove, table, set } = this.screen;
    if (sending || !yourMove) return;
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
    const { stage, alive, set } = this.screen;
    const table = this.game.table;
    if (stage !== 'playing' || this.leaning || seat === 0 || !alive[seat] || !table) return;
    this.leaning = true;
    try {
      let asked: Promise<PeekResult> | undefined;
      // The camera waits for whatever is happening at the table, so the words wait for the camera.
      await this.bar.peek(seat, () => {
        set({ peeking: seat, peekResult: null });
        const late = new Promise<PeekResult>((done) => setTimeout(() => done('no answer'), PEEK_MS));
        asked = Promise.race([late, this.game.peek(sealedPda(table)).then((account): PeekResult => (account ? 'readable' : 'null'), (): PeekResult => 'no answer')]);
      });
      set({ peekResult: (await asked) ?? 'no answer' });
      await new Promise((done) => setTimeout(done, 2400));
      set({ peeking: null, peekResult: null });
      await this.bar.unpeek();
    } finally {
      set({ peeking: null, peekResult: null });
      this.leaning = false;
    }
  }

  private async finish(table: TableState): Promise<void> {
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
    await fundGuest(this.game).catch(() => undefined);
    await this.finish(table);
  }

  again(): void {
    this.bar.setSpeed(1);
    void this.bar.view('lobby');
    this.screen.set({ stage: 'pick' });
  }
}
