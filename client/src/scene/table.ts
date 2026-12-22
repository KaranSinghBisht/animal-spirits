import {
  type BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SpotLight,
  SRGBColorSpace,
  Vector2,
  AdditiveBlending,
} from 'three';
import { need, type Parts } from './assets';
import { around, facing, FELT, SEAT_ANGLE, SEATS } from './places';
import type { Skin } from './skin';
import type { Asset, Seat } from './types';

export const GLOW: Record<Asset, string> = { SOL: '#b07bff', BTC: '#ffa23a', ETH: '#8fb4ff', GOLD: '#ffd257', CASH: '#5fe39a' };

function drinks(): Group {
  const all = new Group();
  const glass = new MeshPhysicalMaterial({ color: '#aebbd0', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0 });
  const whisky = new MeshBasicMaterial({ color: '#a04a08' });
  const cup = new LatheGeometry([[0, 0.004], [0.031, 0.004], [0.034, 0.01], [0.037, 0.082], [0.0345, 0.082], [0.031, 0.014], [0, 0.014]].map(([x, y]) => new Vector2(x, y)), 24);
  const fill = new CylinderGeometry(0.033, 0.0305, 0.036, 24);
  for (const seat of SEATS) {
    const spot = around(SEAT_ANGLE[seat] - 0.42, 0.8, FELT - 0.001);
    const outside = new Mesh(cup, glass);
    const inside = new Mesh(fill, whisky);
    outside.position.copy(spot);
    inside.position.copy(spot).setY(spot.y + 0.033);
    all.add(inside, outside);
  }
  return all;
}

/** A soft round pool of light, for the felt in front of whoever is up. */
function pool(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const pen = canvas.getContext('2d');
  if (pen) {
    const fade = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, 'rgb(150,150,150)');
    fade.addColorStop(0.5, 'rgb(62,62,62)');
    fade.addColorStop(1, 'rgb(0,0,0)');
    pen.fillStyle = fade;
    pen.fillRect(0, 0, 128, 128);
  }
  return new CanvasTexture(canvas);
}

/** The plaque on the felt that names what everyone must claim to be playing. */
class Plaque {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');
  private readonly map: CanvasTexture;
  written = false;
  /** Slides aside when a hat needs the spot. */
  aside = 0;

  constructor() {
    this.canvas.width = 512;
    this.canvas.height = 192;
    this.map = new CanvasTexture(this.canvas);
    this.map.colorSpace = SRGBColorSpace;
    this.map.anisotropy = 8;
    this.mesh = new Mesh(new PlaneGeometry(0.36, 0.135), new MeshBasicMaterial({ map: this.map }));
    this.mesh.rotation.x = -0.5;
    this.mesh.position.set(0, FELT + 0.062, -0.56);
    const back = new Mesh(new PlaneGeometry(0.373, 0.148), new MeshStandardMaterial({ color: '#c08a3a', metalness: 1, roughness: 0.3, side: DoubleSide }));
    back.position.z = -0.002;
    this.mesh.add(back);
    this.mesh.visible = false;
  }

  write(asset: Asset): void {
    const pen = this.canvas.getContext('2d');
    if (!pen) return;
    pen.fillStyle = '#120d0b';
    pen.fillRect(0, 0, 512, 192);
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillStyle = '#e9d9ae';
    pen.font = '500 34px Futura, "Avenir Next", sans-serif';
    pen.fillText('THE TABLE CALLS', 256, 36);
    pen.fillStyle = GLOW[asset];
    pen.font = '700 116px Futura, "Avenir Next", sans-serif';
    pen.fillText(asset, 256, 122);
    this.map.needsUpdate = true;
    this.written = true;
    this.mesh.visible = true;
  }
}

/** The felt, the rail, the drinks, the plaque and the light that marks whose turn it is. */
export class Table {
  readonly root = new Group();
  private readonly plaque = new Plaque();
  private readonly marker: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly lamp = new SpotLight('#ffd08a', 0, 0, 0.3, 1, 0);
  private marked: Seat | null = null;
  private power = 1;

  constructor(parts: Parts, skin: Skin) {
    const table = new Mesh(need(parts, 'props_table').geometry, skin.solid);
    table.receiveShadow = true;
    table.castShadow = true;
    this.marker = new Mesh(
      new PlaneGeometry(0.62, 0.42),
      new MeshBasicMaterial({ map: pool(), color: '#ffb450', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }),
    );
    this.marker.rotation.order = 'YXZ';
    this.marker.rotation.x = -Math.PI / 2;
    this.root.add(table, drinks(), this.plaque.mesh, this.marker, this.lamp, this.lamp.target);
  }

  call(asset: Asset): void {
    this.plaque.write(asset);
  }

  hidePlaque(hidden: boolean): void {
    this.plaque.mesh.visible = !hidden && this.plaque.written;
  }

  /** Makes room on the felt for the hat of whoever sat behind the plaque. */
  shiftPlaque(over: boolean): void {
    this.plaque.aside = over ? 0.3 : 0;
  }

  /** Nothing called, nobody's turn. */
  clear(): void {
    this.plaque.written = false;
    this.hidePlaque(true);
    this.shiftPlaque(false);
    this.mark(null);
  }

  /** Lights the felt and the animal at `seat`; null lets the light die. */
  mark(seat: Seat | null, power = 1): void {
    this.marked = seat;
    this.power = power;
    if (seat === null) return;
    const angle = SEAT_ANGLE[seat];
    this.marker.position.copy(around(angle, 0.66, FELT + 0.0025));
    this.marker.rotation.y = facing(angle);
    this.lamp.position.copy(around(angle, 0.5, 3.1));
    this.lamp.target.position.copy(around(angle, 1.3, 1.25));
  }

  update(now: number, dt: number): void {
    const goal = this.marked === null ? 0 : this.power * (0.5 + 0.2 * Math.sin(now * 4));
    const { material } = this.marker;
    material.opacity += (goal - material.opacity) * Math.min(1, dt * 8);
    this.lamp.intensity = material.opacity * 2.4;
    const { position } = this.plaque.mesh;
    position.x += (this.plaque.aside - position.x) * Math.min(1, dt * 5);
  }
}
