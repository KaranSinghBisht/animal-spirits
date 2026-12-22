import {
  BufferAttribute,
  BufferGeometry,
  Group,
  type InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  NoColorSpace,
  Quaternion,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const BASE = `${import.meta.env.BASE_URL}models/`;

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
  const { scene } = await loader.loadAsync(`${BASE}${file}.glb`);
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

export async function loadTexture(file: string, colour: boolean): Promise<Texture> {
  const texture = await new TextureLoader().loadAsync(`${BASE}${file}.webp`);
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
