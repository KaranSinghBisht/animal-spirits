import { Vector3 } from 'three';
import type { Seat } from './types';

/** Blender is z-up and faces +y; three.js is y-up and faces -z. */
export const at = (x: number, y: number, z: number): Vector3 => new Vector3(x, z, -y);

const RAD = Math.PI / 180;
export const SEAT_ANGLE: Record<Seat, number> = { 0: 270 * RAD, 1: 162 * RAD, 2: 110 * RAD, 3: 18 * RAD };
export const DEALER_ANGLE = 64 * RAD;
export const SEAT_RADIUS = 1.4;
export const FELT = 0.772;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];

/** A point `radius` from the table's middle, on the side of `angle`. */
export const around = (angle: number, radius: number, height: number, sideways = 0): Vector3 =>
  at(Math.cos(angle) * radius - Math.sin(angle) * sideways, Math.sin(angle) * radius + Math.cos(angle) * sideways, height);

/** Turn about the vertical axis that makes something at `angle` face the table. */
export const facing = (angle: number): number => angle + Math.PI / 2;

/** Where each seat's hat comes to rest: clear of the phones, the glasses, the star and one another. Yours is off centre so it does not hide the star. */
export const HAT_SPOT: Record<Seat, Vector3> = { 0: at(-0.34, -0.43, FELT), 1: at(-0.495, 0.161, FELT), 2: at(-0.13, 0.45, FELT), 3: at(0.495, 0.161, FELT) };
/** Hats shrink a touch as they settle, so four of them fit on the felt. */
export const HAT_SIZE = 0.85;

/** Where played cards land: past the top of your own hand, so you can always see them. */
export const PILE = at(-0.03, 0.13, FELT + 0.004);
