import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDS } from './animals';
import { fanSpot } from './cards';
import { Limb } from './limb';
import { Motion, Spring } from './motion';
import { around, facing, FELT, HAT_SIZE, HAT_SPOT, SEAT_ANGLE, SEATS } from './places';
import { ANIMALS } from './types';

const speck = (): BufferGeometry => new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3));

describe('arms', () => {
  it.each(ANIMALS)('the %s can bring its phone hand to its ear', (animal) => {
    const { arms, ear } = BUILDS[animal];
    const limb = new Limb(speck(), arms.R);
    limb.target.copy(ear).sub(arms.R.shoulder);
    limb.solve(1);
    limb.upper.updateMatrixWorld(true);
    expect(limb.hand.getWorldPosition(new Vector3()).distanceTo(limb.target)).toBeLessThan(0.12);
  });

  it('stays bent the way it was modelled when it has nowhere to go', () => {
    const { arms } = BUILDS.bear;
    const limb = new Limb(speck(), arms.R);
    limb.solve(1);
    limb.upper.updateMatrixWorld(true);
    expect(limb.hand.getWorldPosition(new Vector3()).distanceTo(limb.rest)).toBeLessThan(0.01);
  });
});

describe('time', () => {
  it('runs moves faster when told to, and always finishes them', async () => {
    const motion = new Motion();
    motion.speed = 3;
    let last = 0;
    const move = motion.tween(900, (t) => (last = t));
    motion.update(0.15);
    expect(last).toBeGreaterThan(0);
    expect(last).toBeLessThan(1);
    motion.update(0.2);
    await move;
    expect(last).toBe(1);
  });

  it('never leaves anyone waiting after it stops', async () => {
    const motion = new Motion();
    const waiting = motion.wait(10_000);
    motion.stop();
    await expect(waiting).resolves.toBeUndefined();
    await expect(motion.wait(10_000)).resolves.toBeUndefined();
  });

  it('settles a spring on its goal', () => {
    const spring = new Spring();
    spring.goal = 1;
    for (let i = 0; i < 120; i += 1) spring.update(1 / 60);
    expect(spring.value).toBeCloseTo(1, 2);
  });
});

describe('the table', () => {
  it('turns every seat toward the middle', () => {
    for (const seat of SEATS) {
      const spot = around(SEAT_ANGLE[seat], 1.4, 0);
      const ahead = new Vector3(0, 0, -1).applyAxisAngle(new Vector3(0, 1, 0), facing(SEAT_ANGLE[seat]));
      expect(spot.clone().add(ahead.multiplyScalar(1.4)).length()).toBeLessThan(1e-6);
    }
  });

  it('leaves every fallen hat clear of the phones, the glasses, the star and the other hats', () => {
    const brim = 0.284 * HAT_SIZE;
    for (const seat of SEATS) {
      const hat = HAT_SPOT[seat];
      for (const other of SEATS) {
        const phone = around(SEAT_ANGLE[other], 0.72, FELT, 0.3);
        const glass = around(SEAT_ANGLE[other] - 0.42, 0.8, FELT);
        expect(hat.distanceTo(phone)).toBeGreaterThan(brim + 0.07);
        expect(hat.distanceTo(glass)).toBeGreaterThan(brim + 0.037);
        if (other !== seat) expect(hat.distanceTo(HAT_SPOT[other])).toBeGreaterThan(brim + 0.241 * HAT_SIZE);
      }
      expect(hat.distanceTo(new Vector3(0, FELT, 0))).toBeGreaterThan(brim + 0.1);
    }
  });

  it('fans cards evenly around the middle one', () => {
    expect(fanSpot(2, 5, 0.36, 0.2).x).toBeCloseTo(0);
    expect(fanSpot(0, 5, 0.36, 0.2).x).toBeCloseTo(-fanSpot(4, 5, 0.36, 0.2).x);
  });
});
