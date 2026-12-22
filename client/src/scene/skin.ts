import { DoubleSide, MeshPhysicalMaterial, MeshStandardMaterial, type Texture } from 'three';
import { loadTexture } from './assets';

/** The atlas pair a character wears: colour with soft shadow, and roughness/metalness. */
export interface Skin {
  solid: MeshPhysicalMaterial;
  fur: () => MeshStandardMaterial;
}

export async function loadSkin(name: string): Promise<Skin> {
  const [map, orm] = await Promise.all([loadTexture(name, true), loadTexture(`${name}.orm`, false)]);
  return makeSkin(map, orm);
}

function makeSkin(map: Texture, orm: Texture): Skin {
  const solid = new MeshPhysicalMaterial({
    map,
    roughnessMap: orm,
    metalnessMap: orm,
    roughness: 1,
    metalness: 1,
    side: DoubleSide,
    sheen: 0.07,
    sheenRoughness: 0.6,
  });
  solid.sheenColor.set('#6b5140');
  return { solid, fur: () => new MeshStandardMaterial({ map, roughness: 0.62, metalness: 0 }) };
}
