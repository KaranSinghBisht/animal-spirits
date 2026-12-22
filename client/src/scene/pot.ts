import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { linear, type Motion, outCubic } from './motion';
import { around, FELT, SEAT_ANGLE } from './places';
import { ASSETS, type Asset, type Seat } from './types';

const METAL: Record<Asset, [string, number]> = { SOL: ['#7b3bd1', 0.6], BTC: ['#e08a24', 0.75], ETH: ['#6f86c4', 0.45], GOLD: ['#f0b73c', 1], CASH: ['#2f9e5b', 0.35] };

/** Degrees around the star, in the gaps between the places where hats come down. */
const STACKS: Record<Asset, number> = { SOL: 62, BTC: 134, ETH: 198, GOLD: 240, CASH: 324 };

/** Twenty tokens in five stacks: what everyone put in, and what the winner takes. */
export class Pot {
  readonly root = new Group();
  private readonly tokens: Mesh[] = [];
  private readonly homes: Vector3[] = [];

  constructor() {
    const shape = new CylinderGeometry(0.027, 0.027, 0.0082, 28);
    ASSETS.forEach((asset, k) => {
      const [color, metalness] = METAL[asset];
      const material = new MeshStandardMaterial({ color, metalness, roughness: 0.46 });
      const angle = (STACKS[asset] * Math.PI) / 180;
      for (let i = 0; i < 4; i += 1) {
        const token = new Mesh(shape, material);
        const home = around(angle, 0.28, FELT + 0.0052 + i * 0.0088);
        home.x += Math.sin(i * 5 + k) * 0.002;
        token.position.copy(home);
        token.castShadow = true;
        token.receiveShadow = true;
        this.tokens.push(token);
        this.homes.push(home);
        this.root.add(token);
      }
    });
  }

  reset(): void {
    this.tokens.forEach((token, i) => {
      token.position.copy(this.homes[i] ?? token.position);
      token.rotation.set(0, 0, 0);
      token.visible = true;
    });
  }

  async slideTo(seat: Seat, motion: Motion): Promise<void> {
    await Promise.all(this.tokens.map(async (token, i) => {
      const from = token.position.clone();
      const to = around(SEAT_ANGLE[seat], 0.8 - (i % 5) * 0.04, FELT + 0.006 + Math.floor(i / 5) * 0.009, ((i % 5) - 2) * 0.062);
      await motion.wait(i * 38);
      await motion.tween(520, (t) => {
        const e = outCubic(t);
        token.position.lerpVectors(from, to, e);
        token.position.y += Math.sin(Math.PI * e) * 0.16;
        token.rotation.x = e * Math.PI * 4;
      }, linear);
    }));
  }
}
