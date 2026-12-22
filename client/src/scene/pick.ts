import { type Mesh, type Object3D, Raycaster, Vector2 } from 'three';
import type { Seat } from './types';
import type { World } from './world';

type Hit = { slot: number } | { seat: Seat } | null;

/** Turns pointer positions into "this card of yours" or "that rival's cards". */
export class Picker {
  onSlot?: (slot: number) => void;
  onSeat?: (seat: Seat) => void;
  private readonly ray = new Raycaster();
  private readonly spot = new Vector2();
  private down: Hit = null;
  private readonly canvas: HTMLCanvasElement;

  constructor(private readonly world: World) {
    this.canvas = world.stage.renderer.domElement;
    this.canvas.addEventListener('pointermove', this.move);
    this.canvas.addEventListener('pointerdown', this.press);
    this.canvas.addEventListener('pointerup', this.release);
    this.canvas.addEventListener('pointerleave', this.leave);
  }

  private find(event: PointerEvent): Hit {
    const { world } = this;
    if (!world.places) return null;
    const box = this.canvas.getBoundingClientRect();
    this.spot.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    world.rig.point(this.spot.x, this.spot.y);
    this.ray.setFromCamera(this.spot, world.stage.camera);
    if (world.view === 'seat' && world.dip.goal === 0) {
      const mine: Object3D[] = [...world.yours.cards.values()].map((card) => card.mesh);
      const card = this.ray.intersectObjects(mine, false)[0]?.object as Mesh | undefined;
      if (card) return { slot: card.userData.slot as number };
    }
    const rivals = world.places.filter((p) => !p.out && p.seat !== 0).map((p) => p.target);
    const rival = this.ray.intersectObjects(rivals, false)[0]?.object;
    return rival ? { seat: rival.userData.seat as Seat } : null;
  }

  private readonly move = (event: PointerEvent): void => {
    const hit = this.find(event);
    const slot = hit && 'slot' in hit ? hit.slot : -1;
    this.world.yours.hover = slot;
    const live = slot >= 0 ? this.onSlot : hit ? this.onSeat : undefined;
    this.canvas.style.cursor = live ? 'pointer' : 'default';
  };

  private readonly press = (event: PointerEvent): void => {
    this.down = this.find(event);
  };

  private readonly release = (event: PointerEvent): void => {
    const hit = this.find(event);
    const { down } = this;
    this.down = null;
    if (!hit || !down) return;
    if ('slot' in hit && 'slot' in down && hit.slot === down.slot) this.onSlot?.(hit.slot);
    if ('seat' in hit && 'seat' in down && hit.seat === down.seat) this.onSeat?.(hit.seat);
  };

  private readonly leave = (): void => {
    this.world.yours.hover = -1;
  };

  dispose(): void {
    this.canvas.removeEventListener('pointermove', this.move);
    this.canvas.removeEventListener('pointerdown', this.press);
    this.canvas.removeEventListener('pointerup', this.release);
    this.canvas.removeEventListener('pointerleave', this.leave);
  }
}
