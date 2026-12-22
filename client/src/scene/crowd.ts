import { type BufferGeometry, Group, Mesh, MeshBasicMaterial, type Object3D, type Texture, Vector3 } from 'three';
import { frameOf, type Part, type Parts } from './assets';
import { furLayers, furry, hasFur } from './fur';
import { clamp, drift, Spring } from './motion';

/** Beats per minute of the band's tune. The crowd nods to it. */
export const TEMPO = 104;
/** Brightest light the crowd's baked texture can hold; must match art/export_room.py. */
const CROWD_RANGE = 1.5;

/** The baked light turns whoever sits in a dark corner nearly black. These get their own colours back: skin, then suit. */
const OWN_COLOURS: Record<string, [string, string]> = {
  whale: ['0.10, 0.175, 0.29', '0.17, 0.11, 0.06'], frog: ['0.13, 0.27, 0.07', '0.20, 0.09, 0.05'], tortoise: ['0.24, 0.24, 0.09', '0.22, 0.11, 0.05'],
  hawk: ['0.34, 0.19, 0.09', '0.09, 0.13, 0.17'], deadcat: ['0.24, 0.23, 0.25', '0.12, 0.13, 0.20'],
};

/** Guests modelled too high for their chair, in metres. */
const LOWER: Record<string, number> = { whale: 0.19 };

/** A soft light from above in the guest's own colour, with a little of the baked light on top for its shadows and stripes. */
const repaint = (colour: string): string => /* glsl */ `
  float above = 0.5 + 0.5 * dot(normalize(vFacing), normalize(vec3(0.25, 0.85, 0.45)));
  float lit = sqrt(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
  diffuseColor.rgb = vec3(${colour}) * (0.12 + 0.75 * above * above) * (0.6 + lit) + diffuseColor.rgb * 0.22;
`;

interface Regular {
  name: string;
  root: Group;
  parts: Map<string, Group>;
  /** Height when not nodding. */
  rest: number;
  home: number;
  seed: number;
  turn: Spring;
  head: Spring;
  nod: number;
  spins: boolean;
}

const PLAYERS = /deadcat|frog|hawk|dove/;
const SPINS = /sheep|ape|pig|octopus|owl|lemming|rabbit|fox|dove/;

/** Everyone else in the bar. Their light is baked, so they are cheap to draw; they never stop moving. */
export class Crowd {
  readonly root = new Group();
  private readonly regulars: Regular[] = [];
  private readonly furMeshes: Mesh[] = [];
  private readonly solid: MeshBasicMaterial;
  private target: Vector3 | null = null;
  private energy = new Spring(1, 40, 13);
  frozen = false;

  constructor(parts: Parts, map: Texture) {
    this.solid = new MeshBasicMaterial({ map });
    this.solid.color.setScalar(CROWD_RANGE * 1.7);
    const byName = new Map<string, Part[]>();
    for (const [key, part] of parts) {
      const found = /^crowd_(.+)_([a-zA-Z0-9]+)$/.exec(key);
      if (found?.[1]) byName.set(found[1], [...(byName.get(found[1]) ?? []), part]);
    }
    for (const [name, list] of byName) if (!/trumpet|bass|tray/.test(name)) this.regulars.push(this.sit(name, list));
    this.hand('trumpet', byName, 'hawk', 'head');
    this.hand('bass', byName, 'frog', 'body');
    this.hand('tray', byName, 'owl', 'armR');
  }

  /** Seen through this, a guest keeps its shape but can't fade to black. */
  private paint(name: string, part: string): MeshBasicMaterial {
    const colours = OWN_COLOURS[name];
    if (!colours) return this.solid;
    const colour = colours[part === 'head' ? 0 : 1];
    const paint = this.solid.clone();
    paint.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFacing;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacing = mat3(modelMatrix) * normal;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFacing;')
        .replace('#include <map_fragment>', `#include <map_fragment>\n${repaint(colour)}`);
    };
    paint.customProgramCacheKey = () => `guest ${colour}`;
    return paint;
  }

  private mesh(geometry: BufferGeometry, parent: Object3D, paint = this.solid): void {
    parent.add(new Mesh(geometry, paint));
    if (!hasFur(geometry)) return;
    const layered = furLayers(geometry, 7);
    const material = new MeshBasicMaterial({ map: this.solid.map });
    material.color.copy(this.solid.color);
    furry(material, layered, { length: 1.5, droop: 0.4, bright: 1.3 });
    const fur = new Mesh(layered, material);
    this.furMeshes.push(fur);
    parent.add(fur);
  }

  private sit(name: string, list: Part[]): Regular {
    const root = new Group();
    const body = list.find((p) => p.name.endsWith('_body')) ?? list[0];
    if (!body) throw new Error(`Nobody called ${name} in the bar`);
    root.position.copy(body.pivot).setY(0);
    root.rotation.y = body.turn;
    root.updateMatrixWorld(true);
    this.root.add(root);
    const parts = new Map<string, Group>();
    for (const part of list) {
      const group = frameOf(part);
      const limb = part.name.slice(part.name.lastIndexOf('_') + 1);
      this.mesh(part.geometry, group, this.paint(name, limb));
      root.attach(group);
      parts.set(limb, group);
    }
    const rest = -(LOWER[name] ?? 0);
    root.position.y = rest;
    return { name, root, parts, rest, home: root.rotation.y, seed: this.regulars.length * 1.7, turn: new Spring(0, 45, 11), head: new Spring(0, 70, 13), nod: /sheep/.test(name) ? 0.09 : 0.055, spins: SPINS.test(name) };
  }

  /** Gives a prop to whoever carries it. */
  private hand(prop: string, byName: Map<string, Part[]>, owner: string, part: string): void {
    const source = byName.get(prop)?.[0];
    const holder = this.regulars.find((r) => r.name === owner)?.parts.get(part);
    if (!source || !holder) return;
    const group = frameOf(source);
    this.mesh(source.geometry, group);
    this.root.add(group);
    holder.updateWorldMatrix(true, false);
    holder.attach(group);
  }

  /** Everyone stops and turns to look. null lets them go back to their evening. */
  stare(point: Vector3 | null): void {
    this.target = point;
    this.energy.goal = point ? 0 : 1;
    for (const r of this.regulars) {
      const away = point ? this.bearing(r, point) : 0;
      const body = r.spins ? clamp(away * 0.72, -2.3, 2.3) : clamp(away * 0.3, -0.45, 0.45);
      r.turn.goal = body;
      r.head.goal = clamp(away - body, -1.35, 1.35);
    }
  }

  private bearing(r: Regular, point: Vector3): number {
    const angle = Math.atan2(-(point.x - r.root.position.x), -(point.z - r.root.position.z)) - r.home;
    return Math.atan2(Math.sin(angle), Math.cos(angle));
  }

  setFur(on: boolean): void {
    for (const mesh of this.furMeshes) mesh.visible = on;
  }

  update(dt: number, now: number): void {
    if (this.frozen && !this.target) return;
    const energy = this.energy.update(dt);
    const beat = (now * TEMPO * Math.PI) / 60;
    for (const r of this.regulars) this.animate(r, dt, now, beat, energy);
  }

  private animate(r: Regular, dt: number, now: number, beat: number, energy: number): void {
    r.root.rotation.y = r.home + r.turn.update(dt) + drift(now * 0.35, r.seed) * 0.09 * energy;
    const bounce = Math.abs(Math.sin(beat + r.seed * 0.02));
    r.root.position.y = r.rest + bounce * 0.011 * energy;
    const head = r.parts.get('head');
    const player = PLAYERS.test(r.name);
    if (head) {
      const turn = r.head.update(dt) + drift(now * 0.5, r.seed + 4) * (player ? 0.12 : 0.4) * energy;
      head.rotation.set(-Math.sin(beat * 1 + r.seed * 0.05) * r.nod * energy, turn, drift(now * 0.7, r.seed + 1) * 0.07 * energy, 'YXZ');
    }
    if (r.name === 'octopus') return this.pour(r, now, energy);
    const lively = player ? 0.16 : /lemming/.test(r.name) ? 0.2 : 0.07;
    r.parts.get('armL')?.rotation.set(Math.sin(beat + r.seed) * lively * energy, 0, drift(now, r.seed) * 0.06 * energy);
    r.parts.get('armR')?.rotation.set(Math.sin(beat + r.seed + (player ? 2.1 : 0.6)) * lively * energy, 0, drift(now, r.seed + 6) * 0.06 * energy);
  }

  /** Six arms, each busy with something of its own. */
  private pour(r: Regular, now: number, energy: number): void {
    for (let i = 0; i < 6; i += 1) {
      const quick = i === 0 ? 9 : 1.6 + i * 0.3;
      const wide = i === 0 ? 0.07 : 0.13;
      r.parts.get(`arm${i}`)?.rotation.set(Math.sin(now * quick + i * 2) * wide * energy, Math.sin(now * quick * 0.6 + i) * wide * energy, Math.cos(now * quick * 0.8 + i) * wide * 0.6 * energy);
    }
  }
}
