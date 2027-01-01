import type { Game } from '../chain/game';
import { GONE } from '../chain/game';
import { PATIENCE, PHASE, type TableState, WAITING_SECONDS } from '../chain/state';
import { ROLLUP_BUSY } from '../chain/sturdy';
import { tableNow } from '../chain/time';
import { useScreen } from './store';

const EVERY_MS = 2000;
/** The randomness usually takes a second or two. */
const SHUFFLE_MS = 30_000;
const LATE_SECONDS = 4;
/** Looks in a row that found nothing, or got no answer, before the page says so. */
const [GONE_AFTER, SILENT_AFTER] = [2, 5];

const NOBODY_DEALT = 'Nobody dealt within 15 minutes, so the table closed. Open a new one and send the new link.';
const NO_SHUFFLE = 'The random number for this shuffle never arrived. Try a new table.';

/** Watches one table for trouble: a crank that stalls, a deal that never comes, a table that is gone. */
export class Lookout {
  private readonly timer = setInterval(() => this.check(), EVERY_MS);
  private dealtAt = Date.now();
  private asking = false;
  private stopped = false;
  private empty = 0;
  private silent = 0;

  /** `trouble` is told once. `final` when this table can't work any more. */
  constructor(private readonly game: Game, private readonly trouble: (problem: string, final: boolean) => void) {}

  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
  }

  dealtIn(): void {
    this.dealtAt = Date.now();
  }

  /** Somebody touched the page. If the table had stopped waiting for them, it waits again. */
  here(): void {
    const table = this.game.state;
    if (table && table.phase !== PHASE.over && table.alive[0] && (table.missed[0] ?? 0) >= PATIENCE) this.quietly(() => this.game.back());
  }

  private check(): void {
    const table = this.game.state;
    if (useScreen.getState().stage === 'waiting') {
      if (table && tableNow() > table.openedAt + WAITING_SECONDS) this.look((now) => now.phase === PHASE.seated && this.tell(NOBODY_DEALT));
    } else if (!table || table.phase < PHASE.dealing) {
      if (Date.now() - this.dealtAt > SHUFFLE_MS) this.look((now) => now.phase < PHASE.dealing && this.tell(NO_SHUFFLE));
    } else if (table.phase !== PHASE.over && tableNow() - table.nextAt > LATE_SECONDS) {
      // The crank has stalled, or this page has been asleep. Anyone is allowed to tick.
      this.look((now) => now.phase !== PHASE.over && tableNow() - now.nextAt > LATE_SECONDS && this.game.tick());
    }
  }

  /** Judges by what the rollup says now. A page that just woke up only knows how the table was when it fell asleep. */
  private look(then: (now: TableState) => unknown): void {
    const key = this.game.table;
    if (key) this.quietly(async () => {
      const now = await this.game.visit(key).catch(() => undefined);
      if (this.stopped) return;
      this.silent = now === undefined ? this.silent + 1 : 0;
      this.empty = now === null ? this.empty + 1 : 0;
      if (now) await then(now);
      else if (this.silent >= SILENT_AFTER) this.tell(ROLLUP_BUSY, false);
      else if (this.empty >= GONE_AFTER) this.tell(GONE);
    });
  }

  private tell(problem: string, final = true): void {
    if (!this.stopped) this.trouble(problem, final);
  }

  /** One request at a time, and no harm if it fails: the next look comes in two seconds. */
  private quietly(ask: () => Promise<unknown>): void {
    if (this.asking) return;
    this.asking = true;
    void ask().catch(() => undefined).finally(() => (this.asking = false));
  }
}
