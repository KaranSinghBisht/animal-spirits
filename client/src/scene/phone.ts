import { Group, Mesh, PointLight, QuadraticBezierCurve3, TubeGeometry, Vector3, MeshStandardMaterial } from 'three';
import { need, type Parts } from './assets';
import type { Skin } from './skin';

/** Where the receiver hangs, measured from the foot of the phone. */
export const HOOK = new Vector3(-0.05, 0.16, 0);

/** A candlestick telephone. It can shiver, and its receiver can be picked up. */
export class Phone {
  readonly root = new Group();
  readonly receiver = new Group();
  private readonly body = new Group();
  private readonly light = new PointLight('#ff4a26', 0, 1.1, 1.6);
  private readonly cord = new Mesh(new TubeGeometry(), new MeshStandardMaterial({ color: '#3a0a0a', roughness: 0.8 }));
  private ringing = 0;
  private lifted = false;

  constructor(parts: Parts, skin: Skin) {
    this.root.add(this.body);
    this.body.add(this.solid(parts, 'props_phone', skin));
    this.receiver.add(this.solid(parts, 'props_receiver', skin));
    this.receiver.position.copy(HOOK);
    this.body.add(this.receiver);
    this.light.position.set(0, 0.25, 0);
    this.root.add(this.light, this.cord);
    this.cord.frustumCulled = false;
    this.cord.visible = false;
  }

  private solid(parts: Parts, name: string, skin: Skin): Mesh {
    const mesh = new Mesh(need(parts, name).geometry, skin.solid);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Ringing, or in somebody's hand. */
  get busy(): boolean {
    return this.ringing > 0 || this.lifted;
  }

  setRinging(on: boolean): void {
    this.ringing = on ? 1 : 0;
  }

  lift(): void {
    this.lifted = true;
    this.cord.visible = true;
  }

  /** Left off the hook, on the felt. Nobody is coming back to it this game. */
  leave(): void {
    this.cord.visible = true;
    this.drawCord();
    this.lifted = false;
  }

  /** Puts the receiver back on its hook. */
  hang(): void {
    this.lifted = false;
    this.cord.visible = false;
    this.body.add(this.receiver);
    this.receiver.position.copy(HOOK);
    this.receiver.rotation.set(0, 0, 0);
    this.receiver.scale.setScalar(1);
  }

  update(now: number): void {
    const burst = this.ringing * (now % 1.5 < 1 ? 1 : 0);
    const shake = Math.sin(now * 74) * burst;
    this.body.position.set(shake * 0.004, Math.abs(Math.sin(now * 37)) * 0.006 * burst, 0);
    this.body.rotation.z = shake * 0.045;
    if (this.receiver.parent === this.body) this.receiver.rotation.z = Math.sin(now * 81) * 0.09 * burst;
    this.light.intensity = burst * (0.9 + 0.5 * Math.sin(now * 40));
    if (this.lifted) this.drawCord();
  }

  private drawCord(): void {
    const end = this.root.worldToLocal(this.receiver.getWorldPosition(new Vector3()));
    const start = new Vector3(0, 0.02, 0.03);
    const middle = start.clone().lerp(end, 0.5);
    middle.y = Math.min(start.y, end.y) - 0.02;
    this.cord.geometry.dispose();
    this.cord.geometry = new TubeGeometry(new QuadraticBezierCurve3(start, middle, end), 14, 0.0028, 5);
  }
}
