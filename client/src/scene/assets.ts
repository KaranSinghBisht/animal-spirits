import {
  BufferAttribute,
  BufferGeometry,
  Group,
  ImageBitmapLoader,
  type InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  NoColorSpace,
  Quaternion,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { pocket } from './device';

declare const __MODELS_VERSION__: string;

const modelUrl = (path: string): string => `${import.meta.env.BASE_URL}models/${path}?v=${__MODELS_VERSION__}`;

/** A movable part: its geometry sits around the point it turns about. */
export interface Part {
  name: string;
  geometry: BufferGeometry;
  pivot: Vector3;
  turn: number;
  size: number;
}

export type Parts = Map<string, Part>;

/** Unpacks compressed attributes to plain floats, so parts can be moved to new origins without losing precision. */
function plain(source: BufferAttribute | InterleavedBufferAttribute): BufferAttribute {
  const out = new Float32Array(source.count * source.itemSize);
  for (let i = 0; i < source.count; i += 1) {
    for (let k = 0; k < source.itemSize; k += 1) out[i * source.itemSize + k] = source.getComponent(i, k);
  }
  return new BufferAttribute(out, source.itemSize);
}

function toPart(mesh: Mesh): Part {
  const data = mesh.userData as { pivot?: [number, number, number]; turn?: number; size?: number };
  const parentData = (mesh.parent?.userData ?? {}) as typeof data;
  const info = data.pivot ? data : parentData;
  const [x, y, z] = info.pivot ?? [0, 0, 0];
  const pivot = new Vector3(x, z, -y);
  const turn = info.turn ?? 0;
  const size = info.size ?? 1;
  const frame = new Matrix4().compose(pivot, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn), new Vector3(size, size, size));
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(mesh.geometry.attributes)) {
    geometry.setAttribute(name === '_glow' ? 'color' : name, plain(attribute as BufferAttribute));
  }
  geometry.setIndex(mesh.geometry.index);
  mesh.updateWorldMatrix(true, false);
  geometry.applyMatrix4(frame.invert().multiply(mesh.matrixWorld));
  geometry.computeBoundingSphere();
  return { name: mesh.name, geometry, pivot, turn, size };
}

export async function loadParts(file: string): Promise<Parts> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.loadAsync(modelUrl(`${file}.glb`));
  const parts: Parts = new Map();
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    if (node instanceof Mesh) {
      const part = toPart(node);
      parts.set(part.name, part);
    }
  });
  return parts;
}

/** These are 2048 across for everyone. At twice that they looked the same, side by side, and cost 128 MB more. */
const ONE_SIZE = new Set(['bar', 'crowd']);

/** Decoded away from the main thread. Left to the first frame instead, these pictures froze the page for over a second. */
async function picture(url: string): Promise<Texture> {
  if (typeof createImageBitmap === 'undefined') return new TextureLoader().loadAsync(url);
  try {
    const image = await new ImageBitmapLoader().setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).loadAsync(url);
    const texture = new Texture(image);
    texture.needsUpdate = true;
    // Once the graphics card has its copy, ours is only taking up memory.
    texture.onUpdate = () => {
      image.close();
      texture.onUpdate = null;
    };
    return texture;
  } catch {
    return new TextureLoader().loadAsync(url);
  }
}

export async function loadTexture(file: string, colour: boolean): Promise<Texture> {
  const small = pocket() && !ONE_SIZE.has(file);
  const texture = await picture(modelUrl(`${small ? 'small/' : ''}${file}.webp`));
  texture.flipY = false;
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function need(parts: Parts, name: string): Part {
  const part = parts.get(name);
  if (!part) throw new Error(`The model is missing its part "${name}"`);
  return part;
}

/** An empty at the part's own pivot, ready to hold its mesh. */
export function frameOf(part: Part): Group {
  const group = new Group();
  group.name = part.name;
  group.position.copy(part.pivot);
  group.rotation.y = part.turn;
  group.scale.setScalar(part.size);
  return group;
}
