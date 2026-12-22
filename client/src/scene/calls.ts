import { Euler, type Group, Mesh, Quaternion, Vector3 } from 'three';
import { type Actor } from './actor';
import { closeOn, LAST_SHOT, overShoulder, SHOTS, type Shot } from './camera';
import { inQuad, linear, mix, smooth } from './motion';
import { around, FELT, HAT_SIZE, HAT_SPOT, SEAT_ANGLE } from './places';
import { relax, sweep } from './acts';
import type { Place } from './place';
import type { Seat } from './types';
import type { World } from './world';

/** Your own phone, right in front of you. */
const YOUR_PHONE: Shot = { from: around(SEAT_ANGLE[0], 1.3, 1.42, 0.12), to: around(SEAT_ANGLE[0], 0.66, 0.92, 0.3), wide: 56 };

function brace(actor: Actor): void {
  actor.life = 0.2;
  actor.pose.lids.goal = -0.35;
  actor.pose.brow.goal = 1.4;
  actor.pose.rise.goal = 0.045;
}

/** The band stops. Everyone turns. The phone rings, and somebody has to pick it up. */
export async function ring(world: World, seat: Seat): Promise<void> {
  const { motion, audio } = world;
  const place = world.places[seat];
  const { actor, phone } = place;
  const face = place.headAt();
  audio.hush(true);
  world.room.crowd.stare(face);
  world.table.mark(null);
  world.dip.goal = -0.55;
  for (const s of world.alive()) if (s !== seat) world.places[s].actor?.look(face);
  world.dealer.look(face);
  await motion.wait(260);
  phone.setRinging(true);
  audio.play('ring');
  const phoneAt = phone.root.position.clone().setY(FELT + 0.15);
  if (actor) {
    brace(actor);
    actor.look(phoneAt);
  }
  if (world.view === 'seat') void world.rig.go(seat === 0 ? YOUR_PHONE : closeOn(seat, actor?.build.eyes ?? 1.45), 1300);
  await motion.wait(1550);
  if (actor) await lift(world, place, actor);
  await motion.wait(420);
}

async function lift(world: World, place: Place, actor: Actor): Promise<void> {
  const { motion, audio } = world;
  const { phone } = place;
  actor.pose.lean.goal = place.seat === 0 ? 0 : 0.16;
  const hook = phone.receiver.getWorldPosition(new Vector3());
  actor.reach('R', actor.torso.worldToLocal(hook.clone()).add(new Vector3(0, 0.55, 0.06)), 13);
  await motion.wait(420);
  phone.setRinging(false);
  audio.halt('ring');
  audio.play('receiver');
  phone.lift();
  const start = phone.receiver.getWorldPosition(new Vector3());
  actor.pose.lean.goal = 0;
  actor.pose.yaw.goal = 0;
  actor.pose.pitch.goal = actor.build.bow;
  actor.pose.roll.goal = -0.14;
  const yours = place.seat === 0 && world.view === 'seat';
  // Yours goes to your own ear, which is beside the camera, and you look up at everyone looking at you.
  actor.reach('R', actor.build.ear.clone().add(yours ? new Vector3(0.62, -0.02, 0.12) : new Vector3(0.07, -0.06, -0.05)), 12);
  if (yours) void world.rig.go(SHOTS.seat, 900);
  world.loose.attach(phone.receiver);
  const turn = phone.receiver.quaternion.clone();
  const upright = actor.root.getWorldQuaternion(turn.clone()).multiply(new Quaternion().setFromEuler(new Euler(-0.35, 0, 0.3)));
  await motion.tween(480, (t) => {
    phone.receiver.position.lerpVectors(start, heldAt(actor), t);
    phone.receiver.position.y += Math.sin(Math.PI * t) * 0.05;
    phone.receiver.quaternion.slerpQuaternions(turn, upright, t);
    phone.receiver.scale.setScalar(yours ? 1 : 1 + 0.7 * t);
  }, smooth);
}

/** Where the lifted receiver is: in the animal's fist. */
function heldAt(actor: Actor): Vector3 {
  const palm = actor.limbs.R.hand.localToWorld(new Vector3(-0.05, 0.02, -0.065));
  const forward = new Vector3(0, 0.015, -0.115).applyQuaternion(actor.root.getWorldQuaternion(new Quaternion()));
  return palm.add(forward);
}

/** One eye blinks, then the other. Then: wrong number, or the floor opens. */
export async function answer(world: World, seat: Seat, fatal: boolean): Promise<void> {
  const { motion } = world;
  const place = world.places[seat];
  const { actor } = place;
  if (actor) {
    actor.pose.gazeX.goal = 0.3;
    await motion.wait(330);
    actor.pose.gazeX.goal = -0.3;
    await motion.wait(330);
    actor.pose.gazeX.goal = 0;
  }
  await motion.wait(420);
  if (fatal) await fall(world, place);
  else await relief(world, place);
}

async function relief(world: World, place: Place): Promise<void> {
  const { motion, audio } = world;
  const { actor, phone } = place;
  if (actor) {
    actor.life = 1.6;
    actor.pose.lids.goal = 0.75;
    actor.pose.brow.goal = 0.2;
    actor.pose.rise.goal = -0.03;
    actor.pose.pitch.goal = 0.16;
  }
  await motion.wait(520);
  actor?.rest('R');
  const from = phone.receiver.position.clone();
  const home = phone.root.localToWorld(new Vector3(-0.05, 0.16, 0));
  await motion.tween(360, (t) => phone.receiver.position.lerpVectors(from, home, t), smooth);
  audio.play('receiver');
  phone.hang();
  resume(world);
  if (world.view === 'seat') await world.rig.go(SHOTS.seat, 800);
}

/** The band picks up as if nothing happened. */
function resume(world: World): void {
  world.audio.hush(false);
  world.room.crowd.stare(null);
  relax(world);
}

/** The trapdoor. The animal goes; the hat takes its time. */
async function fall(world: World, place: Place): Promise<void> {
  const { motion, audio } = world;
  const { actor, phone } = place;
  if (!actor) return;
  if (place.seat === 0 && world.view === 'seat') return fallYourself(world, place);
  actor.pose.lids.goal = -0.35;
  actor.pose.brow.goal = 2;
  audio.play('trapdoor');
  place.hole.visible = true;
  world.rig.shake = 1;
  const hat = actor.loseHat(world.stage.scene);
  place.hat = hat;
  const landed = drop(world, place, hat);
  void motion.tween(300, (t) => { phone.receiver.position.y -= 0.02 * t; }, linear);
  await motion.tween(560, (t) => { place.falling.position.y = -3.4 * t; }, inQuad);
  world.rig.shake = 0;
  audio.play('whistle');
  place.falling.visible = false;
  leave(world, place);
  phone.hang();
  await motion.wait(700);
  place.hole.visible = false;
  audio.play('gasp');
  await motion.wait(500);
  resume(world);
  if (world.view === 'seat') void world.rig.go(SHOTS.seat, 1100);
  void landed;
  await motion.wait(500);
}

/** Out of the game, and the plaque makes way for the hat if it has to. */
function leave(world: World, place: Place): void {
  place.out = true;
  world.used = true;
  if (place.seat === 2) world.table.shiftPlaque(true);
}

/** How far the hat's brim hangs below the point it is placed by. */
function brim(hat: Group): number {
  let low = 0;
  hat.children[0]?.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.geometry.computeBoundingBox();
    low = Math.min(low, node.geometry.boundingBox?.min.y ?? 0);
  });
  return low;
}

/** The hat hangs in the air for a beat, then drifts down onto its own spot on the felt. */
async function drop(world: World, place: Place, hat: Group): Promise<void> {
  const { motion } = world;
  await motion.wait(900);
  hat.rotation.reorder('YXZ');
  const from = hat.position.clone();
  const { x: pitch, y: yaw, z: roll } = hat.rotation;
  const size = hat.scale.x;
  const sway = new Vector3(-Math.sin(place.angle), 0, -Math.cos(place.angle));
  const rest = (hat.children[0]?.position.clone() ?? new Vector3()).multiplyScalar(HAT_SIZE).applyAxisAngle(new Vector3(0, 1, 0), yaw);
  const land = HAT_SPOT[place.seat].clone().sub(rest);
  land.y -= brim(hat) * HAT_SIZE + 0.004;
  await motion.tween(2300, (t) => {
    const swing = t * Math.PI * 3.5;
    hat.position.lerpVectors(from, land, t).addScaledVector(sway, Math.sin(swing) * 0.14 * (1 - t));
    hat.rotation.set(pitch * (1 - t) + Math.cos(swing) * 0.12 * (1 - t), yaw, roll * (1 - t) + Math.sin(swing) * 0.3 * (1 - t));
    hat.scale.setScalar(mix(size, HAT_SIZE, t));
  }, linear);
  world.audio.play('card');
}

async function fallYourself(world: World, place: Place): Promise<void> {
  const { motion, audio, rig, stage } = world;
  audio.play('trapdoor');
  rig.shake = 1;
  world.yours.root.visible = false;
  await motion.wait(120);
  audio.play('whistle');
  await motion.tween(620, (t) => { rig.drop.set(-2.2 * t); stage.setDark(Math.max(0, t * 1.6 - 0.6)); }, inQuad);
  rig.shake = 0;
  place.phone.hang();
  world.setView('wide');
  const hat = place.actor?.loseHat(stage.scene);
  if (hat) place.hat = hat;
  place.falling.visible = false;
  leave(world, place);
  rig.drop.set(0);
  rig.cut(SHOTS.wide);
  if (hat) void drop(world, place, hat);
  await motion.wait(350);
  await motion.tween(600, (t) => stage.setDark(1 - t));
  audio.play('gasp');
  await motion.wait(450);
  resume(world);
}

/** The last animal sitting takes the tokens. The bar cheers, and the camera comes to rest on the hats. */
export async function win(world: World, seat: Seat): Promise<void> {
  const { motion, audio, dealer, rig } = world;
  const place = world.places[seat];
  const { actor } = place;
  audio.hush(false);
  audio.play('win');
  world.used = true;
  world.table.mark(seat, 0.3);
  world.table.hidePlaque(true);
  world.dip.goal = -1.1;
  if (seat === 0) void rig.go(LAST_SHOT.yours, 1500);
  else void rig.go(closeOn(seat, actor?.build.eyes ?? 1.45), 900);
  void world.pot.slideTo(seat, motion);
  void sweep(world);
  dealer.look(place.headAt());
  dealer.tip.goal = -0.3;
  if (actor) cheer(world, actor);
  await motion.wait(1900);
  if (seat !== 0) void rig.go(LAST_SHOT.theirs, 1500);
  await motion.wait(1600);
  dealer.tip.goal = 0;
  relax(world);
  world.dip.goal = -1.1;
}

function cheer(world: World, actor: Actor): void {
  actor.life = 2;
  actor.pose.brow.goal = 1;
  actor.pose.lids.goal = 0.25;
  actor.reach('R', actor.build.arms.R.shoulder.clone().add(new Vector3(0.12, 0.5, -0.18)), 14);
  void world.motion.tween(3000, (t) => { actor.pose.rise.goal = Math.abs(Math.sin(t * Math.PI * 6)) * 0.05; }, linear);
}

/** Leans over a rival's shoulder. The cards are blank, and the dealer shakes its head. */
export async function peek(world: World, seat: Seat): Promise<void> {
  const { motion, dealer } = world;
  const place = world.places[seat];
  const shot = overShoulder(seat);
  world.dip.goal = -0.6;
  dealer.fan(0);
  for (const card of place.fan.cards) card.show('blank');
  const glide = world.rig.go(shot, 1150);
  await motion.wait(480);
  world.showYourself(true);
  await motion.wait(300);
  world.table.hidePlaque(true);
  dealer.look(null);
  dealer.visit(around(place.angle, -0.24, 1.17), shot.from);
  place.actor?.setOnlyArms(true);
  await glide;
  await dealer.refuse(motion);
}

export async function unpeek(world: World): Promise<void> {
  const { motion, dealer, table } = world;
  dealer.visit(null);
  dealer.fan(1);
  const glide = world.rig.go(SHOTS[world.view], 950);
  await motion.wait(260);
  for (const place of world.places) {
    for (const card of place.fan.cards) card.hide();
    if (place.seat !== 0) place.actor?.setOnlyArms(false);
  }
  await motion.wait(260);
  table.hidePlaque(false);
  world.showYourself(false);
  await glide;
  relax(world);
}
