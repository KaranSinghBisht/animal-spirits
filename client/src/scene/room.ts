import { AdditiveBlending, type BufferGeometry, CanvasTexture, Color, ConeGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, SRGBColorSpace } from 'three';
import { frameOf, loadParts, loadTexture, need } from './assets';
import { Crowd } from './crowd';
import { at } from './places';

/** Brightest light each baked texture can hold; must match art/export_room.py. */
const SHELL_RANGE = 1.0;
const BAR_RANGE = 3.0;
const GLOW_RANGE = 16;

export interface Room {
  root: Group;
  crowd: Crowd;
  glow: MeshBasicMaterial;
}

/** A soft cone of dusty light under the green lamp. */
function lampBeam(): Mesh {
  const material = new ShaderMaterial({
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vH; void main() { vH = uv.y; vec4 v = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-v.xyz); gl_Position = projectionMatrix * v; }',
    fragmentShader: 'varying vec3 vN; varying vec3 vV; varying float vH; void main() { float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(vec3(1., .66, .34) * edge * vH * vH * .055, 1.); }',
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  const cone = new Mesh(new ConeGeometry(1.25, 1.75, 48, 1, true), material);
  cone.position.y = 1.68;
  return cone;
}

/** The model carries a painted price board; ours is live, so the old one goes, box and letters. */
function dropPrintedBoard(geometry: BufferGeometry): void {
  const p = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!index) return;
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const v = index.getX(i);
    const onBoard = p.getX(v) > 1.1 && p.getX(v) < 4.4 && p.getY(v) > 3.14 && p.getY(v) < 3.6 && p.getZ(v) < -5.69 && p.getZ(v) > -5.87;
    if (!onBoard) kept.push(v, index.getX(i + 1), index.getX(i + 2));
  }
  geometry.setIndex(kept);
}

/** Hangs SPIRITS closer to ANIMAL, so the game's own words at the top of the screen do not cover it. */
function tightenSign(geometry: BufferGeometry): void {
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) {
    const onSign = p.getZ(i) < -5.8 && p.getY(i) > 2.9 && p.getX(i) > -1.8 && p.getX(i) < 0.6;
    if (onSign) p.setX(i, p.getX(i) - 0.6);
  }
}

/** A fresh dark board behind the words, washed red and blue where they hang now. The baked one remembers the old spot. */
function signBoard(): Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 76;
  const pen = canvas.getContext('2d');
  if (pen) {
    pen.fillStyle = '#0d090b';
    pen.fillRect(0, 0, 512, 76);
    for (const [x, colour] of [[133, '150,34,20'], [317, '30,66,150']] as const) {
      pen.setTransform(2.6, 0, 0, 1, x, 38);
      const wash = pen.createRadialGradient(0, 0, 0, 0, 0, 46);
      wash.addColorStop(0, `rgba(${colour},.5)`);
      wash.addColorStop(1, `rgba(${colour},0)`);
      pen.fillStyle = wash;
      pen.fillRect(-60, -38, 120, 76);
    }
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const board = new Mesh(new PlaneGeometry(5, 0.74), new MeshBasicMaterial({ map }));
  board.position.copy(at(-2.15, 5.884, 3.22));
  return board;
}

export async function loadRoom(): Promise<Room> {
  const [parts, shell, bar, people] = await Promise.all([loadParts('room'), loadTexture('shell', true), loadTexture('bar', true), loadTexture('crowd', true)]);
  const root = new Group();
  const still = (name: string, material: MeshBasicMaterial): void => {
    const part = need(parts, name);
    const group = frameOf(part);
    group.add(new Mesh(part.geometry, material));
    root.add(group);
  };
  dropPrintedBoard(need(parts, 'room_shell').geometry);
  still('room_shell', new MeshBasicMaterial({ map: shell, color: new Color().setScalar(SHELL_RANGE * 1.35) }));
  still('room_bar', new MeshBasicMaterial({ map: bar, color: new Color().setScalar(BAR_RANGE * 0.95) }));
  const glow = new MeshBasicMaterial({ vertexColors: true, color: new Color().setScalar(GLOW_RANGE), side: DoubleSide });
  dropPrintedBoard(need(parts, 'room_glow').geometry);
  tightenSign(need(parts, 'room_glow').geometry);
  still('room_glow', glow);
  const crowd = new Crowd(parts, people);
  root.add(crowd.root, lampBeam(), signBoard());
  return { root, crowd, glow };
}
