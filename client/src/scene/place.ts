import { BoxGeometry, CircleGeometry, Group, Mesh, MeshBasicMaterial, type Object3D, Vector3 } from 'three';
import { Actor, type Model } from './actor';
import { need, type Parts } from './assets';
import type { Printer } from './cards';
import { HeldFan } from './held';
import { Phone } from './phone';
import { around, at, facing, FELT, SEAT_ANGLE, SEAT_RADIUS } from './places';
import type { Skin } from './skin';
import type { Animal, Player, Seat } from './types';

const LIFT = 0.27;
/** Where the held cards sit, in the character's own space. */
export const CARDS_AT = at(0, 0.555, 0.985);

/** How your own hands move from where a rival would hold them, so they frame your cards instead of covering them. */
const YOURS: Record<Animal, Vector3> = {
  bear: new Vector3(0.1, -0.05, -0.05),
  bull: new Vector3(0.1, -0.05, -0.05),
  swan: new Vector3(0.11, -0.04, -0.05),
  crab: new Vector3(0.15, -0.1, -0.1),
};

export interface Kit {
  models: Record<Animal, Model>;
  props: { parts: Parts; skin: Skin };
  printer: Printer;
}

/** One side of the table: its animal, chair, phone, and the cards it holds. */
export class Place {
  readonly root = new Group();
  readonly falling = new Group();
  readonly phone: Phone;
  readonly fan: HeldFan;
  readonly target: Mesh;
  readonly angle: number;
  readonly hole: Mesh;
  actor?: Actor;
  out = false;
  player?: Player;
  /** The hat left behind after the trapdoor. */
  hat?: Group;

  constructor(readonly seat: Seat, private readonly kit: Kit, world: Object3D) {
    this.angle = SEAT_ANGLE[seat];
    this.fan = new HeldFan(kit.printer, 0.2, 0.19);
    this.phone = new Phone(kit.props.parts, kit.props.skin);
    this.phone.root.position.copy(around(this.angle, 0.72, FELT, 0.3));
    this.phone.root.rotation.y = this.angle - Math.PI / 2;
    this.root.position.copy(around(this.angle, SEAT_RADIUS, 0));
    this.root.rotation.y = facing(this.angle);
    const chair = new Mesh(need(kit.props.parts, 'props_chair').geometry, kit.props.skin.solid);
    chair.scale.set(1.12, 1, 1.12);
    chair.position.z = 0.1;
    chair.castShadow = true;
    chair.receiveShadow = true;
    this.falling.add(chair);
    this.hole = new Mesh(new CircleGeometry(0.62, 4, Math.PI / 4), new MeshBasicMaterial({ color: '#020101' }));
    this.hole.rotation.x = -Math.PI / 2;
    this.hole.position.set(0, 0.016, 0.05);
    this.hole.visible = false;
    this.target = new Mesh(new BoxGeometry(0.62, 0.42, 0.3), new MeshBasicMaterial({ visible: false }));
    this.target.position.copy(CARDS_AT).y += 0.02;
    this.target.userData.seat = seat;
    this.root.add(this.falling, this.hole, this.target);
    world.add(this.root, this.phone.root);
  }

  fill(player: Player): Actor {
    this.player = player;
    this.actor?.dispose();
    this.hat?.removeFromParent();
    this.hat = undefined;
    this.out = false;
    this.fan.clear();
    this.falling.position.set(0, 0, 0);
    this.falling.visible = true;
    this.hole.visible = false;
    this.phone.setRinging(false);
    this.phone.hang();
    const actor = new Actor(player.animal, this.kit.models[player.animal]);
    actor.root.position.y = 0.02;
    this.falling.add(actor.root);
    this.stackHats(actor, player.hats);
    actor.grips.L.add(this.fan.root);
    this.fan.root.position.copy(CARDS_AT).sub(actor.build.arms.L.wrist);
    this.actor = actor;
    return actor;
  }

  /** Hats won at earlier tables, one on top of the other, each a little less straight. */
  private stackHats(actor: Actor, hats: readonly Animal[]): void {
    const head = need(this.kit.models[actor.animal].parts, `${actor.animal}_head`).pivot;
    let height = 0;
    hats.slice(0, 6).forEach((animal, i) => {
      const model = this.kit.models[animal];
      const part = need(model.parts, `${animal}_hat`);
      const holder = new Group();
      const mesh = new Mesh(part.geometry, model.skin.solid);
      mesh.castShadow = true;
      holder.add(mesh);
      holder.scale.setScalar(0.86);
      holder.position.copy(actor.build.crown).sub(head).add(new Vector3(Math.sin(i * 2.3) * 0.02, height, 0));
      holder.rotation.z = -actor.build.stackTilt * 0.6 + Math.sin(i * 4.1) * 0.12;
      height += animal === 'bull' ? 0.21 : animal === 'crab' ? 0.075 : 0.12;
      actor.hats.add(holder);
    });
  }

  /** You see your own arms; everyone else sees the whole animal. */
  setFirstPerson(on: boolean): void {
    if (!this.actor) return;
    this.actor.setOnlyArms(on);
    const { actor } = this;
    actor.root.position.y = 0.02 + (on ? LIFT : 0);
    for (const side of ['L', 'R'] as const) {
      const rest = actor.build.arms[side].wrist.clone();
      if (on) rest.add(YOURS[actor.animal].clone().multiply(new Vector3(side === 'L' ? -1 : 1, 1, 1)));
      actor.setRest(side, rest);
    }
    this.falling.children.forEach((child) => {
      if (child !== this.actor?.root) child.visible = !on;
    });
  }

  headAt(): Vector3 {
    return around(this.angle, SEAT_RADIUS - 0.12, this.actor?.build.eyes ?? 1.45);
  }

  update(dt: number, now: number): void {
    this.phone.update(now);
    this.fan.update(dt);
    if (!this.out) this.actor?.update(dt, now);
  }
}
