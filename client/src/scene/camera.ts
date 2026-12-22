import { type PerspectiveCamera, Vector3 } from 'three';
import { drift, inOut, type Motion, Spring } from './motion';
import { around, at, SEAT_ANGLE } from './places';
import type { Seat, View } from './types';

export interface Shot {
  from: Vector3;
  to: Vector3;
  /** Horizontal field of view in degrees on a wide screen. */
  wide: number;
}

export const SHOTS: Record<View, Shot> = {
  lobby: { from: at(1.75, -2.75, 1.98), to: at(-0.3, 0.9, 1.3), wide: 70 },
  seat: { from: at(0, -1.42, 1.67), to: at(0.03, 1.2, 1.08), wide: 83 },
  table: { from: at(0, -1.02, 1.72), to: at(0, 0.16, 0.86), wide: 62 },
  wide: { from: at(-3.3, -2.9, 2.15), to: at(0.35, 1.6, 1.15), wide: 76 },
};

/** From over a rival's shoulder, down at their cards. */
export function overShoulder(seat: Seat): Shot {
  const angle = SEAT_ANGLE[seat];
  return { from: around(angle, 1.56, 1.36, 0.04), to: around(angle, 0.7, 1.13), wide: 56 };
}

/** The end of the game: the star and the hats left on the felt, high in the frame so words fit underneath. */
export const LAST_SHOT: Record<'yours' | 'theirs', Shot> = {
  yours: { from: at(0, -1.3, 1.7), to: at(0, -0.2, 0.77), wide: 72 },
  theirs: { from: at(0, -2.0, 1.75), to: at(0, -0.7, 0.77), wide: 76 },
};

/** Close on one animal, as seen from the table. */
export function closeOn(seat: Seat, eyes: number): Shot {
  const angle = SEAT_ANGLE[seat];
  const from = SHOTS.seat.from.clone().lerp(around(angle, 0.5, 1.4), seat === 2 ? 0.4 : 0.2);
  return { from, to: around(angle, 1.2, eyes - 0.14), wide: seat === 2 ? 56 : 62 };
}

/** One camera that glides between shots, breathes, and leans a little with the mouse. */
export class CameraRig {
  private readonly from = SHOTS.lobby.from.clone();
  private readonly to = SHOTS.lobby.to.clone();
  private wide = SHOTS.lobby.wide;
  private move = 0;
  private readonly mouseX = new Spring(0, 30, 11);
  private readonly mouseY = new Spring(0, 30, 11);
  readonly drop = new Spring(0, 60, 12);
  orbit = 0;
  shake = 0;

  constructor(private readonly camera: PerspectiveCamera, private readonly motion: Motion, private readonly lens: (wide: number) => number) {}

  /** A later move replaces an earlier one; the earlier promise still settles. */
  async go(shot: Shot, ms = 1100): Promise<void> {
    this.move += 1;
    const id = this.move;
    const start: Shot = { from: this.from.clone(), to: this.to.clone(), wide: this.wide };
    await this.motion.tween(ms, (t) => {
      if (id !== this.move) return;
      this.from.lerpVectors(start.from, shot.from, t);
      this.to.lerpVectors(start.to, shot.to, t);
      this.wide = start.wide + (shot.wide - start.wide) * t;
    }, inOut);
  }

  cut(shot: Shot): void {
    this.move += 1;
    this.from.copy(shot.from);
    this.to.copy(shot.to);
    this.wide = shot.wide;
  }

  point(x: number, y: number): void {
    this.mouseX.goal = x;
    this.mouseY.goal = y;
  }

  update(dt: number, now: number): void {
    const { camera } = this;
    const swing = this.orbit * Math.sin(now * 0.12) * 0.22;
    const from = this.from.clone().sub(this.to).applyAxisAngle(new Vector3(0, 1, 0), swing + this.mouseX.update(dt) * -0.035).add(this.to);
    from.y += this.mouseY.update(dt) * 0.03 + drift(now * 0.4, 2) * 0.006 + this.drop.update(dt);
    from.x += drift(now * 0.33, 5) * 0.007 + (Math.random() - 0.5) * this.shake * 0.02;
    camera.position.copy(from);
    camera.lookAt(this.to.x, this.to.y + this.drop.value * 0.8, this.to.z);
    const fov = this.lens(this.wide);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}

