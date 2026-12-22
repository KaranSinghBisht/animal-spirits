/** Time for the whole bar. Everything that moves goes through here, so one speed setting scales it all. */

export type Ease = (t: number) => number;

export const linear: Ease = (t) => t;
export const smooth: Ease = (t) => t * t * (3 - 2 * t);
export const outCubic: Ease = (t) => 1 - (1 - t) ** 3;
export const inQuad: Ease = (t) => t * t;
export const inOut: Ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/** A cartoon snap: overshoots a little, then settles. */
export const snap: Ease = (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

export const clamp = (x: number, low: number, high: number): number => Math.min(high, Math.max(low, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

interface Job {
  age: number;
  readonly length: number;
  readonly step: (t: number) => void;
  readonly ease: Ease;
  readonly done: () => void;
}

export class Motion {
  speed = 1;
  /** Seconds of bar time since the start. */
  now = 0;
  private jobs = new Set<Job>();
  private stopped = false;

  /** Runs `step` from 0 to 1 over `ms` of bar time. */
  tween(ms: number, step: (t: number) => void, ease: Ease = smooth): Promise<void> {
    if (this.stopped) return Promise.resolve();
    return new Promise((done) => {
      step(ease(0));
      this.jobs.add({ age: 0, length: Math.max(1, ms) / 1000, step, ease, done });
    });
  }

  wait(ms: number): Promise<void> {
    return this.tween(ms, () => undefined);
  }

  update(realSeconds: number): number {
    const dt = realSeconds * this.speed;
    this.now += dt;
    for (const job of [...this.jobs]) {
      job.age += dt;
      const t = clamp(job.age / job.length, 0, 1);
      job.step(job.ease(t));
      if (t >= 1) {
        this.jobs.delete(job);
        job.done();
      }
    }
    return dt;
  }

  /** Finishes every running move at once, so nothing awaits forever. */
  stop(): void {
    this.stopped = true;
    for (const job of [...this.jobs]) job.done();
    this.jobs.clear();
  }
}

/** A value that chases its goal like a spring: quick, then still. */
export class Spring {
  value: number;
  goal: number;
  private velocity = 0;

  constructor(start = 0, private readonly stiffness = 170, private readonly damping = 20) {
    this.value = start;
    this.goal = start;
  }

  set(value: number): void {
    this.value = value;
    this.goal = value;
    this.velocity = 0;
  }

  update(dt: number): number {
    let left = Math.min(dt, 0.1);
    while (left > 0) {
      const h = Math.min(left, 1 / 120);
      this.velocity += ((this.goal - this.value) * this.stiffness - this.velocity * this.damping) * h;
      this.value += this.velocity * h;
      left -= h;
    }
    return this.value;
  }
}

/** Smooth wandering between -1 and 1. */
export const drift = (t: number, seed: number): number =>
  (Math.sin(t * 1.13 + seed * 7.1) + Math.sin(t * 0.71 + seed * 3.7) + Math.sin(t * 1.91 + seed * 1.3)) / 3;
