import {
  BoxGeometry,
  CanvasTexture,
  Color,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  SRGBColorSpace,
} from 'three';
import type { Asset } from './types';

export const CARD_W = 0.108;
export const CARD_H = 0.156;
const W = 432;
const H = 624;

const INK: Record<Asset, string> = { SOL: '#6a2fc0', BTC: '#d97a14', ETH: '#33539c', GOLD: '#b8860f', CASH: '#13804a' };
const PAPER = '#ece3cd';
const FOIL = '#d8a748';

type Pen = CanvasRenderingContext2D;

function polygon(pen: Pen, points: ReadonlyArray<readonly [number, number]>): void {
  pen.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? pen.moveTo(x, -y) : pen.lineTo(x, -y)));
  pen.closePath();
  pen.fill();
}

/** The asset's mark, one unit wide, centred, drawn in the current colour. */
function mark(pen: Pen, asset: Asset): void {
  if (asset === 'SOL') {
    polygon(pen, [[-0.5, -0.46], [0.32, -0.46], [0.5, -0.26], [-0.32, -0.26]]);
    polygon(pen, [[-0.5, 0.26], [0.32, 0.26], [0.5, 0.46], [-0.32, 0.46]]);
    polygon(pen, [[0.5, -0.1], [-0.32, -0.1], [-0.5, 0.1], [0.32, 0.1]]);
  } else if (asset === 'ETH') {
    polygon(pen, [[0, 0.62], [-0.36, 0.02], [0, -0.18], [0.36, 0.02]]);
    polygon(pen, [[-0.36, -0.08], [0, -0.28], [0.36, -0.08], [0, -0.62]]);
  } else if (asset === 'GOLD') {
    polygon(pen, [[-0.6, -0.34], [0.6, -0.34], [0.44, 0.1], [-0.44, 0.1]]);
    polygon(pen, [[-0.4, 0.15], [0.4, 0.15], [0.3, 0.38], [-0.3, 0.38]]);
  } else {
    pen.font = '700 1.3px Futura, "Avenir Next", Arial, sans-serif';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(asset === 'BTC' ? 'B' : '$', 0, 0.06);
    if (asset === 'BTC') for (const x of [-0.17, 0.05]) for (const y of [-0.62, 0.45]) pen.fillRect(x, y, 0.11, 0.17);
  }
}

/** Fine engraved rosette, like the border work on an old share certificate. */
function rosette(pen: Pen, radius: number, waves: number, colour: string): void {
  pen.strokeStyle = colour;
  pen.lineWidth = 1.1;
  for (let ring = 0; ring < 7; ring += 1) {
    pen.beginPath();
    for (let i = 0; i <= 360; i += 1) {
      const a = (i / 360) * Math.PI * 2;
      const r = radius + Math.sin(a * waves + ring * 0.9) * 9 + ring * 1.4;
      pen.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    pen.stroke();
  }
}

function corner(pen: Pen, asset: Asset): void {
  pen.fillStyle = INK[asset];
  pen.font = '500 58px Futura, "Avenir Next", "Trebuchet MS", sans-serif';
  pen.textAlign = 'left';
  pen.textBaseline = 'middle';
  pen.fillText(asset, 38, 66);
  pen.save();
  pen.translate(W - 66, 66);
  pen.scale(46, 46);
  mark(pen, asset);
  pen.restore();
}

function drawFace(pen: Pen, asset: Asset): void {
  const ink = INK[asset];
  pen.fillStyle = PAPER;
  pen.fillRect(0, 0, W, H);
  pen.strokeStyle = ink;
  pen.lineWidth = 7;
  pen.strokeRect(17, 17, W - 34, H - 34);
  pen.lineWidth = 1.5;
  pen.strokeRect(27, 27, W - 54, H - 54);
  corner(pen, asset);
  pen.save();
  pen.translate(W, H);
  pen.rotate(Math.PI);
  corner(pen, asset);
  pen.restore();
  pen.translate(W / 2, H / 2);
  rosette(pen, 156, 24, `${ink}66`);
  for (const [r, colour] of [[142, ink], [134, FOIL], [124, ink]] as const) {
    pen.fillStyle = colour;
    pen.beginPath();
    pen.arc(0, 0, r, 0, Math.PI * 2);
    pen.fill();
  }
  pen.fillStyle = '#f6efdc';
  pen.scale(148, 148);
  mark(pen, asset);
}

function drawBack(pen: Pen): void {
  pen.fillStyle = PAPER;
  pen.fillRect(0, 0, W, H);
  pen.fillStyle = '#7d1220';
  pen.fillRect(18, 18, W - 36, H - 36);
  pen.strokeStyle = FOIL;
  pen.lineWidth = 5;
  pen.strokeRect(50, 50, W - 100, H - 100);
  pen.lineWidth = 1.5;
  pen.strokeRect(60, 60, W - 120, H - 120);
  pen.translate(W / 2, H / 2);
  rosette(pen, 116, 18, 'rgba(216,167,72,.6)');
  rosette(pen, 74, 12, 'rgba(216,167,72,.45)');
  pen.fillStyle = FOIL;
  pen.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? 62 : 17;
    pen.lineTo(Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r);
  }
  pen.closePath();
  pen.fill();
}

function printed(draw: (pen: Pen) => void): MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const pen = canvas.getContext('2d');
  if (pen) draw(pen);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return new MeshStandardMaterial({ map, roughness: 0.55, envMapIntensity: 1.5 });
}

/** Blank face, for a card the rollup refuses to show. */
function drawBlank(pen: Pen): void {
  pen.fillStyle = PAPER;
  pen.fillRect(0, 0, W, H);
  pen.strokeStyle = '#a89c80';
  pen.lineWidth = 7;
  pen.strokeRect(17, 17, W - 34, H - 34);
  pen.translate(W / 2, H / 2);
  rosette(pen, 130, 24, 'rgba(120,108,80,.28)');
}

export type Face = Asset | 'blank';

/** Prints cards. One deck shares five faces, one back and one shape. */
export class Printer {
  readonly geometry = new BoxGeometry(CARD_W, CARD_H, 0.0014);
  private readonly edge = new MeshStandardMaterial({ color: PAPER, roughness: 0.7 });
  private readonly back = printed(drawBack);
  private readonly faces = new Map<Face, MeshStandardMaterial>();
  private readonly flat = new Map<Face, MeshStandardMaterial>();

  face(kind: Face): MeshStandardMaterial {
    let face = this.faces.get(kind);
    if (!face) {
      face = printed((pen) => (kind === 'blank' ? drawBlank(pen) : drawFace(pen, kind)));
      this.faces.set(kind, face);
    }
    return face;
  }

  /** The same face for a card lying flat under the lamp, printed darker so it does not burn out. */
  lying(kind: Face): MeshStandardMaterial {
    let face = this.flat.get(kind);
    if (!face) {
      face = this.face(kind).clone();
      face.color.setScalar(0.4);
      face.envMapIntensity = 0.6;
      this.flat.set(kind, face);
    }
    return face;
  }

  /** A card whose front faces +z. The front keeps the back's design until it is known, so nothing can leak. */
  card(kind?: Face): Card {
    return new Card(this, kind);
  }

  halo(): MeshBasicMaterial {
    return new MeshBasicMaterial({ color: new Color(1.1, 0.55, 0.06), transparent: true, opacity: 0 });
  }

  get sides(): { edge: Material; back: Material } {
    return { edge: this.edge, back: this.back };
  }

  materials(kind?: Face): Material[] {
    const { edge } = this;
    return [edge, edge, edge, edge, kind ? this.face(kind) : this.back, this.back];
  }

  dispose(): void {
    this.geometry.dispose();
    for (const m of [this.edge, this.back, ...this.faces.values(), ...this.flat.values()]) {
      m.map?.dispose();
      m.dispose();
    }
  }
}

export class Card extends Group {
  readonly mesh: Mesh;
  private halo?: Mesh;

  constructor(private readonly printer: Printer, public kind?: Face) {
    super();
    this.mesh = new Mesh(printer.geometry, printer.materials(kind));
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.add(this.mesh);
  }

  show(kind: Face): void {
    this.kind = kind;
    this.mesh.material = this.printer.materials(kind);
  }

  /** Laid on the felt, face up. */
  lay(): void {
    const { edge, back } = this.printer.sides;
    if (this.kind) this.mesh.material = [edge, edge, edge, edge, this.printer.lying(this.kind), back];
  }

  /** Face down again, with nothing left to see. */
  hide(): void {
    this.kind = undefined;
    this.mesh.material = this.printer.materials();
    this.stain(null);
  }

  /** The verdict after a flip: gold for honest, red for a lie. */
  stain(verdict: 'lie' | 'true' | null): void {
    this.setGlow(verdict !== null, 1);
    if (verdict === null) this.halo?.scale.set(1.075, 1.052, 0.5);
    else this.halo?.scale.set(1.14, 1.097, 0.5);
    const colour = (this.halo?.material as MeshBasicMaterial | undefined)?.color;
    if (verdict === 'lie') colour?.setRGB(0.8, 0.004, 0.004);
    else colour?.setRGB(1.1, 0.55, 0.06);
  }

  /** A soft gold edge for cards that are honest to play. */
  setGlow(on: boolean, dt: number): void {
    if (!this.halo && !on) return;
    if (!this.halo) {
      this.halo = new Mesh(this.printer.geometry, this.printer.halo());
      this.halo.scale.set(1.075, 1.052, 0.5);
      this.halo.position.z = -0.0009;
      this.add(this.halo);
    }
    const material = this.halo.material as MeshBasicMaterial;
    material.opacity += ((on ? 0.95 : 0) - material.opacity) * Math.min(1, dt * 9);
    this.halo.visible = material.opacity > 0.02;
  }

  /** Moves the card under another object without it jumping on screen. */
  moveTo(parent: Object3D): void {
    parent.attach(this);
  }
}

/** Places cards as a held fan, fronts toward the holder. */
export function fanSpot(index: number, count: number, radius: number, step: number): { x: number; y: number; z: number; roll: number } {
  const a = (index - (count - 1) / 2) * step;
  return { x: Math.sin(a) * radius, y: Math.cos(a) * radius - radius, z: 0.0024 * index, roll: -a };
}
