import { pocket } from './device';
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
  { sharpness: 0.6, fur: 0.35, glow: false, plain: true },
];
const LAST = LEVELS.length - 1;
/** What the person's own "Quiet bar" button chooses. */
const LITE = 3;
/** Half the strands are lost on a phone's screen, but not on its battery. */
const POCKET_FUR = 0.5;
const TOO_SLOW = 40;
/** This slow, one step down would not be enough. */
const CRAWLING = 18;
const SAMPLE_MS = 1500;
/** A step down has to buy at least this much, or something else is holding the frame rate. */
const WORTH_IT = 1.12;
/** A gap this long is the tab sleeping, not the bar struggling. */
const ASLEEP_MS = 1000;

/**
 * Watches the frame rate and trades detail for smoothness. If a step down doesn't help it tries the light bar once, since
 * some steps change little on some screens. If that doesn't help either, as on a phone saving its battery at 30 frames
 * a second, it gives the detail back and leaves the picture alone.
 * `data-quality="full"` on the host element pins full detail, for recording.
 */
export class Quality {
  level = 0;
  private frames = 0;
  private since = 0;
  private last = 0;
  private lite = false;
  private settled = false;
  /** The first stretch after any change is spent filling the graphics card, and says nothing about the rest. */
  private warm = false;
  /** The frame rate and level before the latest step down. */
  private before: { rate: number; level: number } | null = null;

  constructor(private readonly world: Pick<World, 'stage' | 'room'>, private readonly pinned: boolean, lite = false) {
    if (!lite) return;
    this.lite = true;
    this.level = LITE;
    this.draw();
  }

  watch(time: number): void {
    if (this.lite || this.pinned || this.settled) return;
    const slept = time - this.last > ASLEEP_MS;
    this.last = time;
    if (slept) return this.restart(time);
    this.frames += 1;
    if (time - this.since < SAMPLE_MS) return;
    const rate = (this.frames * 1000) / (time - this.since);
    this.restart(time);
    this.judge(rate);
  }

  private judge(rate: number): void {
    if (!this.warm) return void (this.warm = true);
    const { before } = this;
    this.before = null;
    if (before && rate < TOO_SLOW && rate < before.rate * WORTH_IT) return this.doubt(before);
    if (rate >= TOO_SLOW || this.level === LAST) return;
    this.before = { rate, level: this.level };
    this.apply(Math.min(LAST, this.level + (rate < CRAWLING ? 2 : 1)));
  }

  private doubt(before: { rate: number; level: number }): void {
    if (this.level < LITE) {
      this.before = before;
      return this.apply(LITE);
    }
    this.settled = true;
    this.apply(before.level);
  }

  private restart(time: number): void {
    this.since = time;
    this.frames = 0;
  }

  /** The person's own choice: lightest, or back to full detail and automatic again. */
  setLite(on: boolean): void {
    this.lite = on;
    this.last = 0;
    this.settled = false;
    this.before = null;
    this.apply(on ? LITE : 0);
  }

  /** Sets the picture up for this device before the first frame. */
  begin(): void {
    this.apply(this.level);
  }

  private apply(level: number): void {
    this.level = level;
    this.warm = false;
    const { fur, plain } = this.draw();
    const { crowd } = this.world.room;
    thinFur(pocket() ? Math.min(fur, POCKET_FUR) : fur);
    crowd.setFur(!plain);
    crowd.frozen = this.lite;
  }

  /** The part that needs no models yet, so a device short of memory starts small. */
  private draw(): Level {
    const next = LEVELS[this.level] as Level;
    this.world.stage.setQuality(next.sharpness, next.glow, next.plain);
    return next;
  }
}
