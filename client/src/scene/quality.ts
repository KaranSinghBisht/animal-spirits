import { thinFur } from './fur';
import type { World } from './world';

interface Level {
  sharpness: number;
  fur: number;
  glow: boolean;
  plain: boolean;
}

const LEVELS: readonly Level[] = [
  { sharpness: 1.75, fur: 1, glow: true, plain: false },
  { sharpness: 1.15, fur: 0.7, glow: true, plain: false },
  { sharpness: 0.9, fur: 0.45, glow: true, plain: false },
  { sharpness: 0.8, fur: 0.35, glow: false, plain: true },
];
const LAST = LEVELS.length - 1;
const TOO_SLOW = 28;
const SAMPLE_MS = 3000;
/** A gap this long is the tab sleeping, not the bar struggling. */
const ASLEEP_MS = 1000;

/**
 * Watches the frame rate and trades detail for smoothness, one step for every three slow seconds.
 * It never steps back up by itself. `data-quality="full"` on the host element pins full detail, for recording.
 */
export class Quality {
  level = 0;
  private frames = 0;
  private since = 0;
  private last = 0;
  private lite = false;

  constructor(private readonly world: World, private readonly pinned: boolean) {}

  watch(time: number): void {
    if (this.lite || this.pinned || this.level === LAST) return;
    const slept = time - this.last > ASLEEP_MS;
    this.last = time;
    if (slept) {
      this.since = time;
      this.frames = 0;
      return;
    }
    this.frames += 1;
    if (time - this.since < SAMPLE_MS) return;
    const rate = (this.frames * 1000) / (time - this.since);
    this.since = time;
    this.frames = 0;
    if (rate < TOO_SLOW) this.apply(this.level + 1);
  }

  /** The person's own choice: lightest, or back to full detail and automatic again. */
  setLite(on: boolean): void {
    this.lite = on;
    this.last = 0;
    this.apply(on ? LAST : 0);
  }

  private apply(level: number): void {
    const next = LEVELS[level];
    if (!next) return;
    this.level = level;
    const { stage, room } = this.world;
    stage.setQuality(next.sharpness, next.glow, next.plain);
    thinFur(next.fur);
    room.crowd.setFur(!next.plain);
    room.crowd.frozen = this.lite;
  }
}
