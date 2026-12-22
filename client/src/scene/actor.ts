import { type BufferGeometry, Group, Matrix4, Mesh, type Object3D, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { BUILDS, type Build } from './animals';
import { type Parts, need } from './assets';
import { furLayers, furry, hasFur } from './fur';
import { Limb } from './limb';
import { clamp, drift, Spring } from './motion';
import type { Skin } from './skin';
import type { Animal } from './types';

export type Side = 'L' | 'R';

export interface Model {
  parts: Parts;
  skin: Skin;
}

/** The springs that hold a pose. Setting a goal makes the animal snap to it, then hold. */
interface Pose {
  lean: Spring;
  twist: Spring;
  rise: Spring;
  yaw: Spring;
  pitch: Spring;
  roll: Spring;
  lids: Spring;
  brow: Spring;
  gazeX: Spring;
  gazeY: Spring;
}

const newPose = (): Pose => ({
  lean: new Spring(0, 90, 15),
  twist: new Spring(0, 90, 15),
  rise: new Spring(0, 120, 17),
  yaw: new Spring(0, 130, 19),
  pitch: new Spring(0, 130, 19),
  roll: new Spring(0, 110, 15),
  lids: new Spring(0, 420, 38),
  brow: new Spring(0, 200, 22),
  gazeX: new Spring(0, 300, 30),
  gazeY: new Spring(0, 300, 30),
});

const LAYERS = 16;
const HIP = 0.55;
/** From the middle of the receiver to its wide end. */
const FLARE = 0.07;
/** From the wrist to the middle of the fist. */
const FIST = 0.07;
/** How far down the stem the fist closes, so the wide end stays in sight. */
const GRIP = new Vector3(0, 0.03, 0);

/** One of the four players: a body, a head that looks around, two arms that reach, a face and a hat. */
export class Actor {
  readonly root = new Group();
  readonly torso = new Group();
  readonly head = new Group();
  readonly hats = new Group();
  readonly pose = newPose();
  readonly build: Build;
  readonly limbs: Record<Side, Limb>;
  /** Attached to each hand, for things it carries. */
  readonly grips: Record<Side, Group> = { L: new Group(), R: new Group() };
  readonly armGroups: Record<Side, Group> = { L: new Group(), R: new Group() };
  readonly handGoal: Record<Side, Vector3>;
  /** While it carries something, the right hand stays on it, stretching if it must. */
  carrying: Object3D | null = null;
  private readonly home: Record<Side, Vector3>;
  readonly handSpeed: Record<Side, number> = { L: 11, R: 11 };
  private readonly eyes: Partial<Record<Side, Group>> = {};
  private readonly lids: Array<{ node: Group; travel: number }> = [];
  private readonly brows: Array<{ node: Group; side: number; y: number }> = [];
  private readonly headAt: Vector3;
  private readonly furMeshes: Mesh[] = [];
  private blinkAt = 1 + Math.random() * 3;
  private readonly seed = Math.random() * 100;
  /** 0 frozen in fear, 1 lively. */
  life = 1;

  constructor(readonly animal: Animal, private readonly model: Model) {
    this.build = BUILDS[animal];
    this.headAt = need(model.parts, `${animal}_head`).pivot.clone();
    this.root.add(this.torso);
    this.torso.position.y = HIP;
    this.addPart('body', this.torso, new Vector3(0, HIP, 0));
    this.head.position.copy(this.headAt).sub(new Vector3(0, HIP, 0));
    this.torso.add(this.head);
    this.addFace();
    this.addPart('hat', this.hats, this.headAt);
    this.head.add(this.hats);
    this.limbs = { L: this.addArm('L'), R: this.addArm('R') };
    this.home = { L: this.limbs.L.rest.clone(), R: this.limbs.R.rest.clone() };
    this.handGoal = { L: this.limbs.L.rest.clone(), R: this.limbs.R.rest.clone() };
  }

  private meshes(geometry: BufferGeometry, parent: Object3D, limb?: Limb): void {
    const solid = limb ? new SkinnedMesh(geometry, this.model.skin.solid) : new Mesh(geometry, this.model.skin.solid);
    solid.castShadow = true;
    solid.receiveShadow = true;
    parent.add(solid);
    if (solid instanceof SkinnedMesh && limb) this.bind(solid, limb);
    if (!hasFur(geometry)) return;
    const layered = furLayers(geometry, LAYERS);
    const material = this.model.skin.fur();
    furry(material, layered, this.build.fur);
    const fur = limb ? new SkinnedMesh(layered, material) : new Mesh(layered, material);
    fur.receiveShadow = true;
    parent.add(fur);
    if (fur instanceof SkinnedMesh && limb) this.bind(fur, limb);
    this.furMeshes.push(fur);
  }

  private bind(mesh: SkinnedMesh, limb: Limb): void {
    mesh.frustumCulled = false;
    mesh.bind(limb.skeleton, new Matrix4());
    mesh.bindMode = 'attached';
  }

  /** Adds a part to `parent`, whose own origin sits at `origin` in the character's space. */
  private addPart(name: string, parent: Object3D, origin: Vector3): Group | undefined {
    const part = this.model.parts.get(`${this.animal}_${name}`);
    if (!part) return undefined;
    const holder = new Group();
    holder.position.copy(part.pivot).sub(origin);
    parent.add(holder);
    this.meshes(part.geometry, holder);
    return holder;
  }

  private addFace(): void {
    this.addPart('head', this.head, this.headAt);
    for (const side of ['L', 'R'] as const) {
      this.eyes[side] = this.addPart(`eye${side}`, this.head, this.headAt);
      const up = this.addPart(`lidUp${side}`, this.head, this.headAt);
      const low = this.addPart(`lidLow${side}`, this.head, this.headAt);
      const brow = this.addPart(`brow${side}`, this.head, this.headAt);
      if (up) this.lids.push({ node: up, travel: -this.build.lids.up });
      if (low) this.lids.push({ node: low, travel: this.build.lids.low });
      if (brow) this.brows.push({ node: brow, side: side === 'L' ? -1 : 1, y: brow.position.y });
    }
  }

  private addArm(side: Side): Limb {
    const part = need(this.model.parts, `${this.animal}_arm${side}`);
    const limb = new Limb(part.geometry, this.build.arms[side]);
    const group = this.armGroups[side];
    group.position.copy(part.pivot).sub(new Vector3(0, HIP, 0));
    group.add(limb.upper);
    this.meshes(part.geometry, group, limb);
    limb.hand.add(this.grips[side]);
    this.torso.add(group);
    return limb;
  }

  /** Sends a hand to a point in the character's own space (as modelled, before leaning). */
  reach(side: Side, point: Vector3, quickness = 11): void {
    const shoulder = this.build.arms[side].shoulder;
    this.handGoal[side].copy(point).sub(shoulder);
    this.handSpeed[side] = quickness;
  }

  /** Where a hand returns to when it has nothing to do. */
  setRest(side: Side, point: Vector3): void {
    this.home[side].copy(point).sub(this.build.arms[side].shoulder);
    this.rest(side);
  }

  rest(side: Side, quickness = 9): void {
    this.handGoal[side].copy(this.home[side]);
    this.handSpeed[side] = quickness;
  }

  /** Turns the head toward a point in the world. */
  look(point: Vector3 | null, amount = 1): void {
    if (!point) {
      this.pose.yaw.goal = 0;
      this.pose.pitch.goal = 0;
      return;
    }
    this.root.updateWorldMatrix(true, false);
    const local = this.root.worldToLocal(point.clone()).sub(this.headAt);
    const yaw = Math.atan2(-local.x, -local.z);
    this.pose.yaw.goal = clamp(yaw * amount, -1.15, 1.15);
    this.pose.pitch.goal = clamp(Math.atan2(local.y - 0.2, Math.hypot(local.x, local.z)) * 0.7 * amount, -0.5, 0.45);
  }

  /** Where a receiver goes when it is at the ear: the wide end on the head, the stem in the fist. */
  atEar(size: number): { position: Vector3; turn: Quaternion } {
    this.head.updateWorldMatrix(true, false);
    const stem = this.build.stem.clone().normalize().transformDirection(this.head.matrixWorld);
    const position = this.head.localToWorld(this.build.ear.clone().sub(this.headAt)).addScaledVector(stem, FLARE * size);
    return { position, turn: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), stem) };
  }

  private follow(thing: Object3D): void {
    const goal = this.torso.worldToLocal(thing.localToWorld(GRIP.clone())).sub(this.armGroups.R.position);
    this.handGoal.R.copy(goal).setLength(Math.max(0.1, goal.length() - FIST));
    this.handSpeed.R = 22;
  }

  /** First person: only your own arms are drawn, held up into view. */
  setOnlyArms(on: boolean): void {
    this.head.visible = !on;
    for (const child of this.torso.children) if (child !== this.armGroups.L && child !== this.armGroups.R) child.visible = !on;
  }

  setFur(on: boolean): void {
    for (const mesh of this.furMeshes) mesh.visible = on;
  }

  update(dt: number, now: number): void {
    const { pose, build, seed } = this;
    const calm = this.life * build.fidget;
    for (const spring of Object.values(pose) as Spring[]) spring.update(dt);
    this.torso.position.y = HIP + pose.rise.value + Math.sin(now * 1.7 + seed) * 0.004 * this.life;
    this.torso.rotation.set(-pose.lean.value + drift(now * 0.5, seed) * 0.012 * calm, pose.twist.value, drift(now * 0.4, seed + 3) * 0.012 * calm);
    this.head.rotation.set(pose.pitch.value + drift(now * 0.8, seed + 5) * 0.03 * calm, pose.yaw.value + drift(now * 0.6, seed + 9) * 0.05 * calm, pose.roll.value + drift(now * 0.5, seed + 2) * 0.03 * calm, 'YXZ');
    this.updateFace(now);
    if (this.carrying) this.follow(this.carrying);
    this.limbs.R.stretch += ((this.carrying ? 1.7 : 1) - this.limbs.R.stretch) * (1 - Math.exp(-dt * 10));
    for (const side of ['L', 'R'] as const) {
      const limb = this.limbs[side];
      limb.target.lerp(this.handGoal[side], 1 - Math.exp(-dt * this.handSpeed[side]));
      limb.solve(side === 'L' ? -1 : 1);
    }
  }

  private updateFace(now: number): void {
    const { pose } = this;
    if (now > this.blinkAt) this.blinkAt = now + 1.8 + Math.random() * 3.5;
    const left = this.blinkAt - now;
    const blink = left < 0.13 ? 1 : 0;
    const shut = clamp(Math.max(pose.lids.value, blink), -0.35, 1);
    for (const { node, travel } of this.lids) node.rotation.x = travel * shut;
    for (const { node, side, y } of this.brows) {
      node.position.y = y + pose.brow.value * 0.02;
      node.rotation.z = side * pose.brow.value * 0.25;
    }
    for (const eye of Object.values(this.eyes)) eye.rotation.set(pose.gazeY.value, pose.gazeX.value, 0, 'YXZ');
  }

  /** The hat as it is on screen right now, handed over so it can fall on its own. */
  loseHat(world: Object3D): Group {
    const hat = new Group();
    this.hats.updateWorldMatrix(true, true);
    hat.applyMatrix4(this.hats.matrixWorld);
    hat.scale.setScalar(this.hats.getWorldScale(new Vector3()).x);
    hat.quaternion.copy(this.hats.getWorldQuaternion(new Quaternion()));
    for (const child of [...this.hats.children]) hat.add(child);
    world.add(hat);
    return hat;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const mesh of this.furMeshes) {
      mesh.geometry.dispose();
      (mesh.material as { dispose(): void }).dispose();
    }
  }
}
