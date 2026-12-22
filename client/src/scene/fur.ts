import {
  type BufferAttribute,
  type BufferGeometry,
  DataTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Material,
  RepeatWrapping,
  RGBAFormat,
  Vector3,
} from 'three';

const SIZE = 256;
const ACROSS = 40;
/** How wide one tile of strands is on the animal, in metres. */
const TILE = 0.17;

let strands: DataTexture | undefined;

/** A tile of strand tips seen from above. Red is how tall the strand stands there, green its own shade. */
function strandTexture(): DataTexture {
  if (strands) return strands;
  const data = new Uint8Array(SIZE * SIZE * 4).fill(255);
  for (let i = 0; i < data.length; i += 4) data[i] = 0;
  let seed = 7;
  const random = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const cell = SIZE / ACROSS;
  for (let n = 0; n < ACROSS * ACROSS * 1.5; n += 1) {
    drawStrand(data, random() * SIZE, random() * SIZE, cell * (0.42 + random() * 0.3), 0.55 + random() * 0.45, random());
  }
  strands = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  strands.wrapS = RepeatWrapping;
  strands.wrapT = RepeatWrapping;
  strands.magFilter = LinearFilter;
  strands.minFilter = LinearMipmapLinearFilter;
  strands.generateMipmaps = true;
  strands.anisotropy = 4;
  strands.needsUpdate = true;
  return strands;
}

function drawStrand(data: Uint8Array, cx: number, cy: number, radius: number, tall: number, shade: number): void {
  const reach = Math.ceil(radius);
  for (let y = -reach; y <= reach; y += 1) {
    for (let x = -reach; x <= reach; x += 1) {
      const px = Math.floor(cx) + x;
      const py = Math.floor(cy) + y;
      const height = tall * (1 - Math.hypot(px + 0.5 - cx, py + 0.5 - cy) / radius);
      const i = (((py + SIZE) % SIZE) * SIZE + ((px + SIZE) % SIZE)) * 4;
      if (height * 255 <= (data[i] ?? 0)) continue;
      data[i] = height * 255;
      data[i + 1] = shade * 255;
    }
  }
}

/** Shared by every furry thing: how many of its layers to draw, from 0 to 1. */
const share = { value: 1 };
const all = new Set<InstancedBufferGeometry>();

/** Thins every coat at once: fewer layers, spaced further apart. */
export function thinFur(amount: number): void {
  for (const geometry of all) geometry.instanceCount = Math.max(3, Math.round((geometry.userData.layers as number) * amount));
  share.value = 1 / amount;
}

export const hasFur = (geometry: BufferGeometry): boolean => geometry.hasAttribute('_fur');

/** How many texture units one metre of surface covers. */
function density(geometry: BufferGeometry, index: number[]): number {
  const p = geometry.getAttribute('position') as BufferAttribute;
  const uv = geometry.getAttribute('uv') as BufferAttribute;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let area = 0;
  let flat = 0;
  for (let i = 0; i + 2 < index.length; i += 3) {
    const [i0, i1, i2] = [index[i] ?? 0, index[i + 1] ?? 0, index[i + 2] ?? 0];
    a.fromBufferAttribute(p, i0);
    b.fromBufferAttribute(p, i1).sub(a);
    c.fromBufferAttribute(p, i2).sub(a);
    area += b.cross(c).length();
    flat += Math.abs((uv.getX(i1) - uv.getX(i0)) * (uv.getY(i2) - uv.getY(i0)) - (uv.getX(i2) - uv.getX(i0)) * (uv.getY(i1) - uv.getY(i0)));
  }
  return Math.sqrt(flat / Math.max(area, 1e-9));
}

/** Copies only the furry triangles, drawn once per layer. */
export function furLayers(geometry: BufferGeometry, layers: number): InstancedBufferGeometry {
  const fur = geometry.getAttribute('_fur') as BufferAttribute;
  const source = geometry.getIndex();
  const index: number[] = [];
  const count = source ? source.count : fur.count;
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => (source ? source.getX(i + k) : i + k)) as [number, number, number];
    if (fur.getX(a) + fur.getX(b) + fur.getX(c) > 0.0005) index.push(a, b, c);
  }
  const out = new InstancedBufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) out.setAttribute(name, attribute);
  out.setIndex(index);
  out.setAttribute('layer', new InstancedBufferAttribute(new Float32Array(Array.from({ length: layers }, (_, i) => (i + 1) / layers)), 1));
  out.boundingSphere = geometry.boundingSphere?.clone() ?? null;
  if (out.boundingSphere) out.boundingSphere.radius += 0.1;
  out.userData.density = density(geometry, index);
  out.userData.layers = layers;
  out.instanceCount = Math.max(3, Math.round(layers / share.value));
  out.addEventListener('dispose', () => all.delete(out));
  all.add(out);
  return out;
}

export interface FurLook {
  /** Multiplies the length modelled in Blender. */
  length: number;
  /** How far strand tips hang, as a share of their length. */
  droop: number;
  bright: number;
}

/** Teaches a material to draw itself as layers of strands. */
export function furry(material: Material, geometry: InstancedBufferGeometry, look: FurLook): void {
  const scale = 1 / (TILE * (geometry.userData.density as number));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.strands = { value: strandTexture() };
    shader.uniforms.furLook = { value: new Vector3(look.length, look.droop, look.bright) };
    shader.uniforms.furScale = { value: scale };
    shader.uniforms.furStep = share;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float layer;\nattribute float _fur;\nuniform vec3 furLook;\nuniform float furStep;\nvarying float vLayer;\nvarying float vFur;\nvarying vec2 vFurUv;')
      .replace('#include <begin_vertex>', `vec3 transformed = position;
        float furLength = _fur * furLook.x;
        float height = min(1., layer * furStep);
        transformed += normalize(normal) * furLength * height;
        transformed.y -= furLength * furLook.y * height * height;
        vLayer = height; vFur = _fur; vFurUv = uv;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D strands;\nuniform vec3 furLook;\nuniform float furScale;\nvarying float vLayer;\nvarying float vFur;\nvarying vec2 vFurUv;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 strand = texture2D(strands, vFurUv * furScale);
        if (vFur < 0.0008 || strand.r < vLayer * 0.94) discard;
        diffuseColor.rgb *= (0.42 + 0.85 * vLayer) * (0.72 + 0.56 * strand.g) * furLook.z;`);
  };
  material.customProgramCacheKey = () => 'fur';
}
