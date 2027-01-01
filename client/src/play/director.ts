import { EVENT, type HandState, NONE, PHASE, someonePlays, type TableEvent, type TableState } from '../chain/state';
import { type Asset, type Bar, type Seat } from '../scene/types';
import { useScreen } from './store';
import { ANIMAL_NAME, animalAt, ASSET_NAME, assetAt, claim, nextOdds, oddsLine } from './words';

/** Your cards normally arrive with the deal. The table waits a minute for you, so a slow network gets most of that. */
const HAND_WAIT_MS = 20_000;
/** Once only house animals are left, the program hurries too. */
const FAST = 3;

/** Plays the table's events back in the 3D bar, one after another, and only then lets you move. */
export class Director {
  private queue: { event: TableEvent; table: TableState }[] = [];
  private seen = 0;
  private running = false;
  private hand: HandState | null = null;
  /** Your cards by round, because the picture can be a round behind the table. */
  private readonly dealt = new Map<number, number[]>();
  private latest: TableState | null = null;
  /** The round that was dealt face down to you because your cards were late. */
  private blind = 0;
  private finished = false;
  /** More happened than the table still remembers, so the bar has to be set again instead of played on. */
  private behind = false;
  private stopped = false;

  constructor(private readonly bar: Bar, private readonly ended: (table: TableState) => void) {}

  /** Picks up a game already in progress: set the bar the way the table is now, then carry on. */
  async rejoin(table: TableState, hand: HandState): Promise<void> {
    this.latest = table;
    this.hand = hand;
    this.seen = Math.max(0, ...table.events.map((event) => event.no + 1));
    this.behind = true;
    await this.run();
  }

  /** The visitor has left this table. Whatever is still moving finishes, and nothing more is shown or reported. */
  stop(): void {
    this.stopped = true;
    this.queue = [];
  }

  /** Sets the bar the way the table is now, without what happened in between. */
  private async catchUp(table: TableState): Promise<void> {
    const { alive, set } = useScreen.getState();
    set({ alive: [...table.alive], counts: [...table.cards], calls: [...table.calls], asset: table.asset, selected: [], caption: 'Your chair is still warm.' });
    this.bar.setSpeed(6);
    for (const seat of [0, 1, 2, 3] as const) if (!table.alive[seat] && alive[seat]) await this.bar.answer(seat, true);
    this.bar.callAsset(assetAt(table.asset));
    const mine = this.hand?.round === table.round ? this.hand : null;
    this.blind = table.alive[0] && !mine ? table.round : 0;
    if (mine) await this.layOut(table, mine);
    else await this.bar.deal(table.cards as [number, number, number, number], []);
    this.bar.setSpeed(1);
  }

  /** All five of yours are dealt, so each lands in its own place. Then the ones already played leave again. */
  private async layOut(table: TableState, hand: HandState): Promise<void> {
    const [, ...others] = table.cards as [number, number, number, number];
    await this.bar.deal([table.alive[0] ? 5 : 0, ...others], table.alive[0] ? hand.cards.map(assetAt) : []);
    const gone = [0, 1, 2, 3, 4].filter((card) => !((hand.left >> card) & 1));
    if (table.alive[0] && gone.length) await this.bar.play(0, gone.length, gone);
  }

  takeHand(hand: HandState): void {
    // Only a hand the table was waiting for changes anything. The echo of your own move must not hand you the turn again.
    const awaited = this.hand?.round !== hand.round;
    this.hand = hand;
    this.dealt.set(hand.round, hand.cards);
    if (awaited && !this.running && this.latest && this.latest.phase !== PHASE.over) void this.run();
  }

  take(table: TableState): void {
    if (this.stopped) return;
    this.latest = table;
    // The table remembers its last couple of dozen events. A phone that slept for minutes has missed some for good.
    if ((table.events[0]?.no ?? 0) > this.seen) [this.queue, this.behind] = [[], true];
    else for (const event of table.events) if (event.no >= this.seen) this.queue.push({ event, table });
    this.seen = Math.max(this.seen, ...table.events.map((event) => event.no + 1));
    if (!someonePlays(table)) this.bar.setSpeed(FAST);
    if (!this.running) void this.run();
  }

  private async run(): Promise<void> {
    this.running = true;
    // What went wrong with your last move is old news once the game goes on.
    useScreen.getState().set({ yourMove: false, ...(this.queue.length && { problem: null }) });
    while (this.behind && this.latest && !this.stopped) {
      this.behind = false;
      await this.catchUp(this.latest);
    }
    for (let next = this.queue.shift(); next; next = this.queue.shift()) {
      if (someonePlays(next.table)) this.bar.setSpeed(this.queue.length > 4 ? 1.7 : 1);
      await this.show(next.event, next.table);
      if (this.stopped) return;
      if (this.behind) return this.run();
    }
    if (this.stopped) return;
    const { hand, latest } = this;
    if (this.blind && latest && hand?.round === this.blind && latest.round === this.blind) {
      this.blind = 0;
      await this.layOut(latest, hand);
      if (this.queue.length) return this.run();
    }
    this.running = false;
    this.settle();
  }

  /** Everything has been shown: hand the table over to the person, or wait for the next animal. */
  private settle(): void {
    const table = this.latest;
    if (!table || this.stopped) return;
    const yours = table.phase === PHASE.turn && table.turn === 0 && table.alive[0] === true && this.hand?.round === table.round;
    const turn = table.phase === PHASE.turn ? (table.turn as Seat) : null;
    this.bar.turn(turn);
    useScreen.getState().set({ table, hand: this.hand, turn, yourMove: yours, asset: table.asset === NONE ? null : table.asset });
    if (yours) this.markHonest(table);
    if (table.phase !== PHASE.over || this.finished) return;
    this.finished = true;
    this.ended(table);
  }

  private markHonest(table: TableState): void {
    const { hand } = this;
    if (!hand) return;
    this.bar.setHonest([0, 1, 2, 3, 4].filter((card) => (hand.left >> card) & 1 && (hand.cards[card] === table.asset || hand.cards[card] === 4)));
  }

  private show(event: TableEvent, table: TableState): Promise<void> {
    const acts: Record<number, () => Promise<void>> = {
      [EVENT.deal]: () => this.deal(event, table),
      [EVENT.play]: () => this.play(event),
      [EVENT.call]: () => this.call(event),
      [EVENT.flip]: () => this.flip(event),
      [EVENT.ring]: () => this.ring(event),
      [EVENT.answer]: () => this.answer(event),
      [EVENT.win]: () => this.win(event),
    };
    return acts[event.kind]?.() ?? Promise.resolve();
  }

  private name(seat: number): string {
    return seat === 0 ? 'You' : `The ${ANIMAL_NAME[this.animal(seat)]}`;
  }

  private animal(seat: number) {
    return animalAt(this.latest?.animals[seat] ?? 0);
  }

  private async deal(event: TableEvent, table: TableState): Promise<void> {
    const { alive, set } = useScreen.getState();
    const counts = alive.map((here) => (here ? 5 : 0)) as [number, number, number, number];
    const cards = alive[0] ? await this.handFor(event.b) : [];
    this.blind = alive[0] && !cards.length ? event.b : 0;
    const asset = assetAt(event.a);
    set({ asset: event.a, counts, selected: [], hand: this.hand, table, caption: `Round ${event.b}. Everyone has to play ${ASSET_NAME[asset]}, or say they did.` });
    this.bar.callAsset(asset);
    this.bar.setSelected([]);
    this.bar.turn(null);
    await this.bar.deal(counts, cards);
  }

  private async handFor(round: number): Promise<Asset[]> {
    const until = Date.now() + HAND_WAIT_MS;
    const passed = () => (this.hand?.round ?? 0) > round;
    while (!this.dealt.has(round) && !passed() && Date.now() < until) await new Promise((done) => setTimeout(done, 60));
    return (this.dealt.get(round) ?? []).map(assetAt);
  }

  private async play(event: TableEvent): Promise<void> {
    const { counts, asset, set } = useScreen.getState();
    const seat = event.seat as Seat;
    const mine = seat === 0 ? [0, 1, 2, 3, 4].filter((card) => (event.b >> card) & 1) : undefined;
    set({
      turn: seat, selected: [], counts: counts.map((count, index) => (index === seat ? count - event.a : count)),
      caption: `${this.name(seat)} ${seat === 0 ? 'say' : 'says'}: ${claim(event.a, assetAt(asset ?? 0))}.`,
    });
    this.bar.turn(seat);
    this.bar.setHonest([]);
    if (event.c) this.bar.tell(seat);
    await this.bar.play(seat, event.a, mine);
  }

  private async call(event: TableEvent): Promise<void> {
    const whom = event.a === 0 ? 'you a liar' : `${this.name(event.a).replace('The', 'the')} a liar`;
    useScreen.getState().set({ turn: event.seat as Seat, caption: `${this.name(event.seat)} ${event.seat === 0 ? 'call' : 'calls'} ${whom}.` });
    this.bar.turn(null);
    this.bar.setHonest([]);
    await this.bar.accuse(event.seat as Seat, event.a as Seat);
  }

  private async flip(event: TableEvent): Promise<void> {
    const cards = [event.a, event.b].filter((card) => card !== NONE).map(assetAt);
    const named = cards.map((card) => ASSET_NAME[card]).join(' and ');
    useScreen.getState().set({ caption: event.c ? `A lie. It was ${named}.` : `The truth. ${honest(cards, named)}` });
    await this.bar.flip(cards, event.c === 1);
  }

  private async ring(event: TableEvent): Promise<void> {
    const wrong = event.seat === 0 ? 'You were wrong, so your phone rings.' : `${this.name(event.seat)} was wrong, so its phone rings.`;
    useScreen.getState().set({ turn: event.seat as Seat, caption: `${wrong} ${oddsLine(event.a)}` });
    await this.bar.ring(event.seat as Seat);
  }

  private async answer(event: TableEvent): Promise<void> {
    const { calls, alive, set } = useScreen.getState();
    const seat = event.seat;
    const here = seat === 0 ? 'You stay.' : `${this.name(seat)} stays.`;
    const out = seat === 0 ? 'You’re out.' : `${this.name(seat)} is out.`;
    set({ caption: event.a ? `The floor opens. ${out}` : `Wrong number. ${here} ${nextOdds(event.b)}`, calls: calls.map((count, index) => (index === seat ? event.b : count)) });
    await this.bar.answer(seat as Seat, event.a === 1);
    if (event.a) set({ alive: alive.map((sitting, index) => sitting && index !== seat), turn: null });
  }

  private async win(event: TableEvent): Promise<void> {
    useScreen.getState().set({ caption: event.seat === 0 ? 'Last animal sitting. The table is yours.' : `${this.name(event.seat)} takes the table.` });
    this.bar.setSpeed(1);
    await this.bar.win(event.seat as Seat);
  }
}

/** Cash stands in for anything, which surprises people the first time. */
function honest(cards: Asset[], named: string): string {
  return cards.includes('CASH') ? `It was ${named}, and cash counts as anything.` : `It was ${named}.`;
}
