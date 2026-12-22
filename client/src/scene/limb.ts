import {
  Bone,
  type BufferAttribute,
  type BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  Skeleton,
  Uint16BufferAttribute,
  Vector3,
} from 'three';
import { clamp, smooth } from './motion';

/** Where an arm bends, measured on the model in the character's own space. */
export interface Joints {
  shoulder: Vector3;
  elbow: Vector3;
  wrist: Vector3;
}

const step = (low: number, high: number, x: number): number => smooth(clamp((x - low) / (high - low), 0, 1));

/** Adds bone weights to an arm whose vertices are measured from its shoulder. */
function weigh(geometry: BufferGeometry, joints: Joints): void {
  const p = geometry.getAttribute('position') as BufferAttribute;
  const elbow = joints.elbow.clone().sub(joints.shoulder);
  const wrist = joints.wrist.clone().sub(joints.shoulder);
  const forearm = wrist.clone().sub(elbow).normalize();
  const bend = elbow.clone().normalize().add(forearm).normalize();
  const bones: number[] = [];
  const weights: number[] = [];
  const v = new Vector3();
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i);
    const past = step(-0.07, 0.07, v.clone().sub(elbow).dot(bend));
    const hand = step(-0.03, 0.02, v.clone().sub(wrist).dot(forearm)) * past;
    bones.push(0, 1, 2, 0);
    weights.push(1 - past, past - hand, hand, 0);
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(bones, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
}

/** Two bones that reach for a point. */
export class Limb {
  readonly upper = new Bone();
  readonly lower = new Bone();
  readonly hand = new Bone();
  readonly skeleton: Skeleton;
  readonly target: Vector3;
  readonly rest: Vector3;
  /** Extra turn of the hand, on top of following the forearm. */
  readonly twist = new Quaternion();
  /** How much longer than modelled the arm may grow to reach its target. */
  stretch = 1;
  private readonly elbow: Vector3;
  private readonly lengths: [number, number];
  private readonly restUpper: Vector3;
  private readonly restLower: Vector3;

  constructor(geometry: BufferGeometry, joints: Joints) {
    weigh(geometry, joints);
    this.elbow = joints.elbow.clone().sub(joints.shoulder);
    this.rest = joints.wrist.clone().sub(joints.shoulder);
    this.target = this.rest.clone();
    const lower = this.rest.clone().sub(this.elbow);
    this.lengths = [this.elbow.length(), lower.length()];
    this.restUpper = this.elbow.clone().normalize();
    this.restLower = lower.clone().normalize();
    this.lower.position.copy(this.elbow);
    this.hand.position.copy(lower);
    this.upper.add(this.lower);
    this.lower.add(this.hand);
    this.upper.updateMatrixWorld(true);
    this.skeleton = new Skeleton([this.upper, this.lower, this.hand], [this.upper, this.lower, this.hand].map((b) => new Matrix4().copy(b.matrixWorld).invert()));
  }

  /** Bends the arm so the wrist meets `target`; the hand keeps the turn it had at rest unless twisted. */
  solve(outward: number): void {
    const full = this.lengths[0] + this.lengths[1] - 0.004;
    const grown = clamp(this.target.length() / full, 1, this.stretch);
    const [a, b] = this.lengths.map((length) => length * grown) as [number, number];
    this.upper.scale.setScalar(grown);
    const reach = clamp(this.target.length(), 0.08, full * grown);
    const aim = this.target.clone().normalize();
    const pole = new Vector3(outward * 0.8, -1, 0.25);
    pole.addScaledVector(aim, -pole.dot(aim)).normalize();
    const cos = clamp((a * a + reach * reach - b * b) / (2 * a * reach), -1, 1);
    const elbow = aim.clone().multiplyScalar(a * cos).addScaledVector(pole, a * Math.sqrt(1 - cos * cos));
    const upperTurn = new Quaternion().setFromUnitVectors(this.restUpper, elbow.clone().normalize());
    const lowerTurn = new Quaternion().setFromUnitVectors(this.restLower, aim.clone().multiplyScalar(reach).sub(elbow).normalize());
    this.upper.quaternion.copy(upperTurn);
    this.lower.quaternion.copy(upperTurn.clone().invert().multiply(lowerTurn));
    const half = new Quaternion().slerp(lowerTurn, 0.5);
    this.hand.quaternion.copy(lowerTurn.clone().invert().multiply(half)).multiply(this.twist);
  }
}
