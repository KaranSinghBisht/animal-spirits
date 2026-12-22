import { Vector3 } from 'three';
import type { Card } from './cards';
import { closeOn, SHOTS } from './camera';
import { linear, outCubic, smooth } from './motion';
import { around, FELT, PILE, SEATS } from './places';
import type { Asset, Player, Seat, View } from './types';
import type { World } from './world';

const FLAT_DOWN = Math.PI / 2;
const FLAT_UP = -Math.PI / 2;

/** Throws a card in an arc from where it is to a spot in the world. */
function fly(world: World, card: Card, to: Vector3, tilt: number, spin: number, ms: number, arc = 0.16): Promise<void> {
  card.moveTo(world.loose);
  const from = card.position.clone();
  const turn = { x: card.rotation.x, y: card.rotation.y, z: card.rotation.z };
  const size = card.scale.x;
  return world.motion.tween(ms, (t) => {
    const e = outCubic(t);
    card.position.lerpVectors(from, to, e);
    card.position.y += Math.sin(Math.PI * t) * arc;
    card.rotation.set(turn.x + (tilt - turn.x) * e, turn.y * (1 - e), turn.z + (spin - turn.z) * e);
    card.scale.setScalar(size + (1 - size) * e);
  }, linear);
}

const GLIDE: Record<View, number> = { lobby: 1600, seat: 1700, table: 900, wide: 1600 };

/** Moves to a named view. Back in the lobby after a game, the lights dip and the empty chairs are taken again. */
export async function view(world: World, name: View): Promise<void> {
  if (name !== 'lobby' || !world.used) {
    world.setView(name);
    return world.rig.go(SHOTS[name], GLIDE[name]);
  }
  await world.motion.tween(300, (t) => world.stage.setDark(t));
  world.fill(world.places.flatMap(({ player }) => player ?? []));
  world.call(null);
  world.idle();
  await world.motion.tween(600, (t) => world.stage.setDark(1 - t));
}

/** Animals already sitting hop as the new party arrives. */
export async function seat(world: World, players: [Player, Player, Player, Player]): Promise<void> {
  const { motion } = world;
  await motion.tween(260, (t) => world.stage.setDark(t));
  world.fill(players);
  world.setView(world.view);
  await motion.tween(420, (t) => world.stage.setDark(1 - t));
  await Promise.all(SEATS.map(async (s) => {
    const actor = world.places[s].actor;
    if (!actor) return;
    await motion.wait(s * 130);
    actor.pose.brow.goal = 1;
    actor.look(world.dealer.root.position);
    await motion.wait(520);
    actor.pose.brow.goal = 0;
    actor.look(null);
  }));
}

async function dealOne(world: World, seatTo: Seat, slot: number, kind: Asset | undefined): Promise<void> {
  const place = world.places[seatTo];
  const card = world.printer.card(seatTo === 0 ? kind : undefined);
  const from = world.dealer.gloves.R.getWorldPosition(new Vector3());
  card.position.copy(from);
  card.rotation.set(FLAT_DOWN, 0, 0);
  world.loose.add(card);
  world.audio.play('card');
  if (seatTo === 0 && place.fan.root.visible === false) {
    const goal = world.yours.root.getWorldPosition(new Vector3());
    await fly(world, card, goal, FLAT_DOWN * 0.2, 0, 360, 0.1);
    world.yours.adopt(slot, card);
    return;
  }
  await fly(world, card, place.fan.root.getWorldPosition(new Vector3()), FLAT_DOWN, place.angle, 340, 0.12);
  if (seatTo === 0) {
    card.removeFromParent();
    place.fan.add();
    if (kind) world.yours.add(slot, kind);
  } else place.fan.adopt(card);
}

/** The dealer sweeps up the old cards and throws a new hand to everyone still sitting. */
export async function deal(world: World, counts: readonly number[], hand: Asset[]): Promise<void> {
  const { dealer, motion } = world;
  world.used = true;
  await sweep(world);
  world.clearCards();
  dealer.fan(0);
  dealer.tip.goal = -0.1;
  const flights: Promise<void>[] = [];
  for (let n = 0; n < Math.max(...counts); n += 1) {
    for (const s of SEATS) {
      if (n >= (counts[s] ?? 0)) continue;
      const spot = around(world.places[s].angle, 0.55, 1.12);
      dealer.look(spot);
      dealer.reach('R', dealer.root.position.clone().lerp(spot, 0.42));
      flights.push(dealOne(world, s, n, hand[n]));
      await motion.wait(82);
      dealer.reach('R', null);
      await motion.wait(28);
    }
  }
  await Promise.all(flights);
  dealer.look(null);
  dealer.tip.goal = 0;
  dealer.fan(1);
}

/** The dealer pulls the played cards in and leaves the felt clear. */
export async function sweep(world: World): Promise<void> {
  const { dealer, motion } = world;
  const cards = world.pile.splice(0);
  world.last = [];
  if (cards.length === 0) return;
  dealer.reach('L', PILE.clone().setY(FELT + 0.12));
  world.audio.play('cards');
  await motion.wait(200);
  const to = dealer.gloves.L.getWorldPosition(new Vector3());
  await Promise.all(cards.map((card, i) => motion.wait(i * 14).then(() => fly(world, card, to, FLAT_DOWN, 0, 300, 0.08))));
  dealer.reach('L', null);
  for (const card of cards) card.removeFromParent();
}

/** A face-down card from nowhere, for when the bar joined a game halfway through. */
function spare(world: World, from: Vector3): Card {
  const card = world.printer.card();
  card.position.copy(from);
  world.loose.add(card);
  return card;
}

/** Cards slide face down onto the pile. */
export async function play(world: World, seatFrom: Seat, count: number, positions?: number[]): Promise<void> {
  const place = world.places[seatFrom];
  const actor = place.actor;
  let cards: Card[];
  if (seatFrom === 0) {
    cards = world.yours.take(positions ?? world.yours.first(count), world.loose);
    for (let i = 0; i < cards.length; i += 1) place.fan.take()?.removeFromParent();
  } else cards = Array.from({ length: count }, () => place.fan.take() ?? spare(world, place.headAt()));
  actor?.reach('R', new Vector3(0.12, 1.0, -0.72), 16);
  if (actor) actor.pose.lean.goal = seatFrom === 0 ? 0 : 0.13;
  world.last = cards;
  await Promise.all(cards.map(async (card, i) => {
    await world.motion.wait(i * 120);
    world.audio.play('card');
    const apart = (i - (cards.length - 1) / 2) * 0.075;
    const to = PILE.clone().add(new Vector3(apart + (Math.random() - 0.5) * 0.05, (world.pile.length + i) * 0.0022, (Math.random() - 0.5) * 0.05));
    await fly(world, card, to, FLAT_DOWN, (Math.random() - 0.5) * 0.9, 460, 0.12);
    if (card.kind === undefined || seatFrom === 0) card.hide();
  }));
  world.pile.push(...cards);
  actor?.rest('R');
  if (actor) actor.pose.lean.goal = 0;
}

/** Each animal gives itself away in its own way. */
export function tell(world: World, s: Seat): void {
  const actor = world.places[s].actor;
  if (!actor || world.places[s].out) return;
  const { pose, animal } = actor;
  const { motion } = world;
  if (animal === 'swan') {
    pose.yaw.goal = 0.85;
    pose.lids.goal = 0.35;
    void motion.wait(1100).then(() => { pose.yaw.goal = 0; pose.lids.goal = 0; });
  } else if (animal === 'bull') {
    void motion.tween(700, (t) => { pose.pitch.goal = Math.sin(t * Math.PI * 3) * 0.16; pose.rise.goal = Math.abs(Math.sin(t * Math.PI * 3)) * 0.02; }, linear).then(() => { pose.pitch.goal = 0; pose.rise.goal = 0; });
  } else if (animal === 'crab') {
    const rest = actor.build.arms.L.wrist;
    void motion.tween(1100, (t) => actor.reach('L', rest.clone().add(new Vector3(0, Math.abs(Math.sin(t * Math.PI * 5)) * 0.05, -0.02)), 30), linear).then(() => actor.rest('L'));
  } else {
    void motion.tween(800, (t) => { pose.roll.goal = Math.sin(t * Math.PI * 6) * 0.07 * (1 - t); pose.gazeX.goal = Math.sin(t * Math.PI * 2) * 0.35; pose.brow.goal = Math.sin(t * Math.PI) * 0.9; }, linear).then(() => { pose.roll.goal = 0; pose.gazeX.goal = 0; });
  }
}

/** A finger, a stare, and the accused sits up. */
export async function accuse(world: World, by: Seat, against: Seat): Promise<void> {
  const { motion } = world;
  const accuser = world.places[by].actor;
  const accused = world.places[against].actor;
  const them = world.places[against].headAt();
  for (const s of world.alive()) if (s !== against) world.places[s].actor?.look(them);
  world.dealer.look(them);
  if (accuser) {
    const local = accuser.root.worldToLocal(them.clone());
    accuser.pose.lean.goal = by === 0 ? 0 : 0.2;
    accuser.pose.brow.goal = -1;
    accuser.reach('R', accuser.build.arms.R.shoulder.clone().lerp(local, 0.55), 20);
  }
  if (by !== 0 && world.view === 'seat') void world.rig.go(closeOn(by, accuser?.build.eyes ?? 1.45), 420);
  await motion.wait(480);
  if (accused) {
    accused.pose.brow.goal = 1.2;
    accused.pose.lids.goal = -0.3;
    accused.pose.rise.goal = 0.05;
    accused.look(world.places[by].headAt());
  }
  await motion.wait(520);
  accuser?.rest('R');
  if (accuser) accuser.pose.lean.goal = 0;
}

/** The dealer lifts the last play off the pile and turns it to face you. */
export async function flip(world: World, kinds: Asset[], lied: boolean): Promise<void> {
  const { motion, dealer } = world;
  const cards = world.last.slice(0, kinds.length);
  while (cards.length < kinds.length) cards.push(spare(world, PILE.clone().setY(FELT + 0.02)));
  for (const card of cards) if (!world.pile.includes(card)) world.pile.push(card);
  const middle = new Vector3(0, 1.08, 0.02);
  const seated = world.view === 'seat';
  if (seated) {
    world.dip.goal = -0.42;
    void world.rig.go({ from: new Vector3(0, 1.52, 1.2), to: new Vector3(0, 1.12, -0.2), wide: 62 }, 620);
  }
  dealer.fan(0);
  dealer.look(middle);
  const spots = cards.map((_, i) => new Vector3((i - (cards.length - 1) / 2) * 0.17, middle.y, middle.z));
  dealer.reach('L', middle.clone().add(new Vector3(0.24, 0.02, -0.1)));
  dealer.reach('R', middle.clone().add(new Vector3(-0.24, 0.02, -0.1)));
  for (const s of world.alive()) world.places[s].actor?.look(middle);
  await Promise.all(cards.map((card, i) => fly(world, card, spots[i] ?? middle, 0, 0, 380, 0.05)));
  for (const card of cards) card.rotation.y = Math.PI;
  await motion.wait(90);
  for (const [i, card] of cards.entries()) {
    const kind = kinds[i];
    if (kind) card.show(kind);
    world.audio.play('flip');
    const bad = kind !== world.called && kind !== 'CASH';
    await motion.tween(240, (t) => { card.rotation.y = Math.PI * (1 - t); card.scale.setScalar(1 + 0.35 * Math.sin(t * Math.PI * 0.5)); }, smooth);
    card.stain(bad ? 'lie' : 'true');
    await motion.wait(60);
  }
  const liar = lied ? 1 : 0;
  dealer.tip.goal = -0.16 * liar;
  await motion.wait(720);
  dealer.reach('L', null);
  dealer.reach('R', null);
  dealer.tip.goal = 0;
  for (const card of cards) card.lay();
  void Promise.all(cards.map((card, i) => fly(world, card, new Vector3(PILE.x + (i - (cards.length - 1) / 2) * 0.12, FELT + 0.03 + i * 0.002, PILE.z), FLAT_UP, (Math.random() - 0.5) * 0.4, 380, 0.05).then(() => card.stain(null))));
  dealer.fan(1);
  await motion.wait(240);
  relax(world);
  if (seated) void world.rig.go(SHOTS.seat, 700);
}

/** Everyone still sitting goes back to their cards. */
export function relax(world: World): void {
  world.dealer.look(null);
  for (const s of world.alive()) {
    const actor = world.places[s].actor;
    if (!actor) continue;
    actor.look(null);
    for (const key of ['brow', 'lids', 'rise', 'lean', 'roll', 'gazeX', 'gazeY'] as const) actor.pose[key].goal = 0;
    actor.life = 1;
    actor.rest('R');
    actor.rest('L');
  }
  world.dip.goal = world.view === 'seat' ? 0 : -0.55;
}
