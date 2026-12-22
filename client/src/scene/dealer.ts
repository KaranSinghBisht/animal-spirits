import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  Points,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  Vector3,
} from 'three';
import { frameOf, need, type Part, type Parts } from './assets';
import { type Printer } from './cards';
import { drift, linear, type Motion, Spring } from './motion';
import { around, DEALER_ANGLE, facing } from './places';
import type { Skin } from './skin';

const HOVER = 1.5;
const GLOVE = { L: new Vector3(-0.33, -0.235, -0.2), R: new Vector3(0.33, -0.235, -0.2) } as const;
const DECK = 13;

function fourPointStar(size: number): ShapeGeometry {
  const shape = new Shape();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? size : size * 0.2;
    const a = (i * Math.PI) / 4;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new ShapeGeometry(shape);
}

/** Star dust that hangs around the dealer. */
function dust(): Points<BufferGeometry, ShaderMaterial> {
  const spots: number[] = [];
  const seeds: number[] = [];
  for (let i = 0; i < 26; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.26 + Math.random() * 0.26;
    spots.push(Math.cos(a) * r, -0.24 + Math.random() * 0.68, Math.sin(a) * r);
    seeds.push(Math.random());
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(spots, 3));
  geometry.setAttribute('seed', new Float32BufferAttribute(seeds, 1));
  const material = new ShaderMaterial({
    uniforms: { time: { value: 0 }, scale: { value: 800 } },
    vertexShader: `attribute float seed; uniform float time; uniform float scale; varying float vShine;
      void main() { vec3 p = position; p.y += sin(time * .7 + seed * 40.) * .03; p.x += cos(time * .5 + seed * 20.) * .02;
        vShine = pow(.5 + .5 * sin(time * (1.2 + seed * 2.) + seed * 60.), 3.);
        vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = scale * (.012 + seed * .02) * (.4 + vShine) / -v.z; }`,
    fragmentShader: `varying float vShine;
      void main() { vec2 q = abs(gl_PointCoord - .5) * 2.; float s = 1. - smoothstep(.0, .9, pow(q.x, .5) + pow(q.y, .5) - .05); if (s < .02) discard; gl_FragColor = vec4(vec3(1.6, 2.2, 4.5) * (.3 + vShine), s); }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  return new Points(geometry, material);
}

/** MagicBlock's cube in its wizard hat. It floats, shuffles, deals and flips, and never speaks. */
export class Dealer {
  readonly root = new Group();
  readonly body = new Group();
  readonly gloves: Record<'L' | 'R', Group>;
  readonly yaw = new Spring(0, 80, 14);
  readonly pitch = new Spring(0, 80, 14);
  readonly tip = new Spring(0, 90, 13);
  readonly height = new Spring(0, 50, 11);
  private readonly goals = { L: GLOVE.L.clone(), R: GLOVE.R.clone() };
  private readonly eyes: Group;
  private readonly hat: Group;
  private readonly deck: Mesh[] = [];
  private readonly dust = dust();
  private readonly lamp = new PointLight('#7f9dff', 0.22, 2.2, 1.6);
  private base = HOVER;
  private no = 0;
  private spread = 1;
  private spreadGoal = 1;
  private blinkAt = 2;
  winking = false;
  private readonly home = around(DEALER_ANGLE, 1.18, HOVER);
  private readonly station = this.home.clone();
  private heading = facing(DEALER_ANGLE);

  constructor(parts: Parts, skin: Skin, printer: Printer) {
    const placed = (name: string): { part: Part; group: Group } => {
      const part = need(parts, name);
      const group = frameOf(part);
      const mesh = new Mesh(part.geometry, skin.solid);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return { part, group };
    };
    this.eyes = placed('props_blockEyes').group;
    this.eyes.position.set(0, 0.002, -0.15);
    this.hat = placed('props_blockHat').group;
    this.hat.position.set(0, 0.15, 0.005);
    const cube = placed('props_blockCube').group;
    cube.position.set(0, 0, 0);
    this.body.add(cube, this.eyes, this.hat);
    this.gloves = { L: placed('props_gloveL').group, R: placed('props_gloveR').group };
    this.addStar();
    this.root.add(this.body, this.gloves.L, this.gloves.R, this.dust, this.lamp);
    this.lamp.position.set(0, -0.12, -0.45);
    this.root.position.copy(around(DEALER_ANGLE, 1.18, HOVER));
    this.root.rotation.y = facing(DEALER_ANGLE);
    for (let i = 0; i < DECK; i += 1) {
      const card = new Mesh(printer.geometry, printer.materials());
      this.deck.push(card);
      this.root.add(card);
    }
  }

  private addStar(): void {
    const star = new Mesh(fourPointStar(0.058), new MeshBasicMaterial({ color: new Color(3.2, 4.6, 9) }));
    star.position.set(0.05, 0.085, -0.145);
    star.rotation.set(0.24, Math.PI - 0.35, 0.1);
    this.hat.add(star);
  }

  /** Sends a glove to a point in the world; null sends it home. */
  reach(side: 'L' | 'R', point: Vector3 | null): void {
    this.goals[side].copy(point ? this.root.worldToLocal(point.clone()) : GLOVE[side]);
  }

  /** Cards between the gloves: 1 is a full arc, 0 is a squared deck. */
  fan(amount: number): void {
    this.spreadGoal = amount;
  }

  look(point: Vector3 | null): void {
    if (!point) {
      this.yaw.goal = 0;
      this.pitch.goal = 0;
      return;
    }
    const local = this.root.worldToLocal(point.clone());
    this.yaw.goal = Math.max(-1.1, Math.min(1.1, Math.atan2(-local.x, -local.z)));
    this.pitch.goal = Math.max(-0.5, Math.min(0.4, Math.atan2(local.y, Math.hypot(local.x, local.z)) * 0.7));
  }

  /** Floats over to a spot and faces a point there; null sends it back to its place. */
  visit(spot: Vector3 | null, toward?: Vector3): void {
    this.station.copy(spot ?? this.home);
    this.heading = toward ? Math.atan2(-(toward.x - this.station.x), -(toward.z - this.station.z)) : facing(DEALER_ANGLE);
  }

  /** Shakes its head: no. */
  async refuse(motion: Motion): Promise<void> {
    await motion.tween(1300, (t) => { this.no = Math.sin(t * Math.PI * 5) * 0.62 * (1 - t * 0.35); }, linear);
    this.no = 0;
  }

  /** Back to its own place with a full fan, whatever it was doing. */
  settle(): void {
    this.look(null);
    this.visit(null);
    this.fan(1);
    this.reach('L', null);
    this.reach('R', null);
    this.tip.goal = 0;
  }

  update(dt: number, now: number): void {
    for (const spring of [this.yaw, this.pitch, this.tip, this.height]) spring.update(dt);
    const glide = 1 - Math.exp(-dt * 5);
    const turn = Math.atan2(Math.sin(this.heading - this.root.rotation.y), Math.cos(this.heading - this.root.rotation.y));
    this.root.rotation.y += turn * glide;
    this.root.position.x += (this.station.x - this.root.position.x) * glide;
    this.root.position.z += (this.station.z - this.root.position.z) * glide;
    this.base += (this.station.y - this.base) * glide;
    this.root.position.y = this.base + this.height.value + Math.sin(now * 1.25) * 0.018;
    this.body.rotation.set(this.pitch.value + drift(now * 0.6, 4) * 0.03, this.yaw.value + this.no, drift(now * 0.7, 8) * 0.035, 'YXZ');
    this.hat.rotation.x = this.tip.value;
    this.blink(now);
    const ease = 1 - Math.exp(-dt * 10);
    for (const side of ['L', 'R'] as const) {
      const glove = this.gloves[side];
      glove.position.lerp(this.goals[side], ease);
      glove.position.y += Math.sin(now * 1.6 + (side === 'L' ? 0 : 1.4)) * 0.0006;
    }
    this.spread += (this.spreadGoal - this.spread) * ease;
    this.placeDeck(now);
    this.dust.material.uniforms.time!.value = now;
  }

  private blink(now: number): void {
    if (now > this.blinkAt) this.blinkAt = now + 2.2 + Math.random() * 3;
    const shut = this.blinkAt - now < 0.12;
    this.eyes.scale.y = shut || this.winking ? 0.12 : 1;
  }

  /** Cards arc from one glove to the other; a riffle runs along them. */
  private placeDeck(now: number): void {
    const { L, R } = this.gloves;
    const from = L.position.clone().add(new Vector3(0.07, 0.01, -0.03));
    const to = R.position.clone().add(new Vector3(-0.07, 0.01, -0.03));
    const packed = from.clone().lerp(from, 1);
    this.deck.forEach((card, i) => {
      const t = i / (DECK - 1);
      const open = from.clone().lerp(to, t);
      const wave = Math.sin(now * 2.6 - t * 5) * 0.006;
      open.y += 0.14 * t * (1 - t) * this.spread + wave * this.spread;
      card.position.copy(packed).lerp(open, this.spread);
      card.position.z += -i * 0.0032;
      card.rotation.set(0, 0, Math.atan2(0.14 * (1 - 2 * t), 0.5) * 0.9 * this.spread);
    });
  }

  dispose(): void {
    this.root.removeFromParent();
    this.dust.geometry.dispose();
    this.dust.material.dispose();
  }
}
