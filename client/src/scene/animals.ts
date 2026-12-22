import { Vector3 } from 'three';
import type { Joints } from './limb';
import { at } from './places';
import type { Animal } from './types';

/** What differs between the four players once their models are loaded. */
export interface Build {
  arms: { L: Joints; R: Joints };
  /** Where the hats of beaten rivals start stacking. */
  crown: Vector3;
  stackTilt: number;
  /** How far the eyelids travel to close, in radians. */
  lids: { up: number; low: number };
  /** Resting lid droop, 0 is as modelled. */
  sleepy: number;
  /** The side of the head where a receiver goes, and which way its stem points from there. */
  ear: Vector3;
  stem: Vector3;
  /** How far the neck bends forward and sideways on the phone. */
  bow: number;
  tilt: number;
  eyes: number;
  fur: { length: number; droop: number; bright: number };
  /** The restless one stays busy, the grave one barely moves. */
  fidget: number;
}

const pair = (s: Vector3, e: Vector3, w: Vector3): Build['arms'] => {
  const flip = (v: Vector3): Vector3 => new Vector3(-v.x, v.y, v.z);
  return { R: { shoulder: s, elbow: e, wrist: w }, L: { shoulder: flip(s), elbow: flip(e), wrist: flip(w) } };
};

const DEG = Math.PI / 180;

export const BUILDS: Record<Animal, Build> = {
  bear: {
    arms: pair(at(0.3, -0.03, 1.06), at(0.45, 0.13, 0.84), at(0.235, 0.4, 0.905)),
    crown: at(0.02, -0.02, 1.77),
    stackTilt: 0.13,
    lids: { up: 62 * DEG, low: 26 * DEG },
    sleepy: 0,
    ear: at(0.275, 0.13, 1.42),
    stem: at(0.42, 0.42, -0.8),
    bow: 0,
    tilt: -0.14,
    eyes: 1.468,
    fur: { length: 1.15, droop: 0.45, bright: 1.35 },
    fidget: 0.7,
  },
  bull: {
    arms: pair(at(0.3, -0.035, 1.068), at(0.5, 0.13, 0.84), at(0.245, 0.4, 0.905)),
    crown: at(-0.02, -0.03, 1.93),
    stackTilt: -0.1,
    lids: { up: 58 * DEG, low: 24 * DEG },
    sleepy: 0,
    ear: at(0.225, 0.16, 1.42),
    stem: at(0.42, 0.42, -0.8),
    bow: 0,
    tilt: -0.14,
    eyes: 1.476,
    fur: { length: 1.6, droop: 0.5, bright: 1.45 },
    fidget: 1,
  },
  swan: {
    arms: pair(at(0.34, 0.06, 0.92), at(0.36, 0.22, 0.84), at(0.205, 0.425, 0.915)),
    crown: at(0.026, 0.035, 1.76),
    stackTilt: 0.32,
    lids: { up: 48 * DEG, low: 30 * DEG },
    sleepy: 0,
    ear: at(0.075, 0.07, 1.65),
    stem: at(0.62, 0.12, -0.78),
    bow: -0.3,
    tilt: -0.42,
    eyes: 1.678,
    fur: { length: 1.2, droop: 0.5, bright: 1.9 },
    fidget: 0.45,
  },
  crab: {
    arms: {
      L: { shoulder: at(-0.31, 0.05, 0.97), elbow: at(-0.5, 0.16, 0.9), wrist: at(-0.36, 0.435, 0.87) },
      R: { shoulder: at(0.31, 0.05, 0.97), elbow: at(0.5, 0.16, 0.9), wrist: at(0.3, 0.435, 0.87) },
    },
    crown: at(0, 0.02, 1.4),
    stackTilt: -0.14,
    lids: { up: 70 * DEG, low: 36 * DEG },
    sleepy: 0,
    ear: at(0.25, 0.12, 1.24),
    stem: at(0.66, 0.5, -0.5),
    bow: 0,
    tilt: -0.1,
    eyes: 1.51,
    fur: { length: 1, droop: 0.4, bright: 1.2 },
    fidget: 1.2,
  },
};
