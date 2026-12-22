import { Group, type Object3D, Vector3 } from 'three';
import { Card, fanSpot, type Printer } from './cards';
import type { Asset } from './types';

/** The cards a rival is holding: backs outward, fronts unknown to us. */
export class HeldFan {
  readonly root = new Group();
  readonly cards: Card[] = [];

  constructor(private readonly printer: Printer, private readonly radius: number, private readonly step: number) {
    this.root.rotation.x = 0.2;
  }

  add(): Card {
    const card = this.printer.card();
    this.cards.push(card);
    this.root.add(card);
    this.arrange(1);
    return card;
  }

  take(): Card | undefined {
    return this.cards.pop();
  }

  adopt(card: Card): void {
    this.cards.push(card);
    this.root.attach(card);
  }

  clear(): void {
    for (const card of this.cards.splice(0)) card.removeFromParent();
  }

  arrange(blend: number): void {
    this.cards.forEach((card, i) => {
      const spot = fanSpot(i, this.cards.length, this.radius, this.step);
      card.position.lerp(new Vector3(spot.x, spot.y, spot.z), blend);
      card.rotation.set(card.rotation.x * (1 - blend), card.rotation.y * (1 - blend), card.rotation.z + (spot.roll - card.rotation.z) * blend);
      card.scale.lerp(new Vector3(1, 1, 1), blend);
    });
  }

  update(dt: number): void {
    this.arrange(1 - Math.exp(-dt * 14));
  }
}

/** Your own fan, close to the camera. Each card keeps the place it was dealt, 0 to 4, until the hand is over. */
export class YourFan {
  readonly root = new Group();
  readonly cards = new Map<number, Card>();
  selected = new Set<number>();
  honest = new Set<number>();
  hover = -1;

  constructor(private readonly printer: Printer) {
    this.root.rotation.x = -0.2;
  }

  add(slot: number, kind: Asset): Card {
    const card = this.printer.card(kind);
    this.adopt(slot, card);
    return card;
  }

  adopt(slot: number, card: Card): void {
    card.mesh.userData.slot = slot;
    this.cards.set(slot, card);
    this.root.attach(card);
  }

  /** Takes the cards dealt to these places, still where they are on screen. */
  take(slots: number[], parent: Object3D): Card[] {
    const taken: Card[] = [];
    for (const slot of slots) {
      const card = this.cards.get(slot);
      if (!card) continue;
      card.setGlow(false, 1);
      card.moveTo(parent);
      this.cards.delete(slot);
      taken.push(card);
    }
    this.selected.clear();
    this.honest.clear();
    this.hover = -1;
    return taken;
  }

  /** The first `count` places that still hold a card. */
  first(count: number): number[] {
    return [...this.cards.keys()].sort((a, b) => a - b).slice(0, count);
  }

  clear(): void {
    for (const card of this.cards.values()) card.removeFromParent();
    this.cards.clear();
    this.selected.clear();
    this.honest.clear();
  }

  update(dt: number): void {
    const blend = 1 - Math.exp(-dt * 16);
    const order = [...this.cards.keys()].sort((a, b) => a - b);
    order.forEach((slot, i) => {
      const card = this.cards.get(slot);
      if (!card) return;
      const spot = fanSpot(i, order.length, 0.36, 0.2);
      const lift = (this.selected.has(slot) ? 0.036 : 0) + (this.hover === slot ? 0.012 : 0);
      const goal = new Vector3(spot.x + Math.sin(-spot.roll) * lift, spot.y + Math.cos(spot.roll) * lift, spot.z * 1.6);
      card.position.lerp(goal, blend);
      card.rotation.set(card.rotation.x * (1 - blend), card.rotation.y * (1 - blend), card.rotation.z + (spot.roll - card.rotation.z) * blend);
      card.setGlow(this.honest.has(slot), dt);
    });
  }
}
