import { BoxGeometry, CanvasTexture, Color, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { at } from './places';
import { ASSETS, type Asset } from './types';

/** The old amber price board over the stage. The asset being called burns brightest. */
export class Board {
  readonly mesh: Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly map: CanvasTexture;

  constructor() {
    this.canvas.width = 1536;
    this.canvas.height = 180;
    this.map = new CanvasTexture(this.canvas);
    this.map.colorSpace = SRGBColorSpace;
    this.mesh = new Mesh(new PlaneGeometry(2.98, 0.349), new MeshBasicMaterial({ map: this.map, color: new Color(3, 3, 3) }));
    this.mesh.position.copy(at(2.75, 4.7, 3.2));
    const box = new Mesh(new BoxGeometry(3.08, 0.43, 0.08), new MeshBasicMaterial({ color: '#0b0706' }));
    box.position.z = -0.045;
    this.mesh.add(box);
    this.show(null);
  }

  show(called: Asset | null): void {
    const pen = this.canvas.getContext('2d');
    if (!pen) return;
    pen.fillStyle = '#060403';
    pen.fillRect(0, 0, 1536, 180);
    pen.font = '700 92px Menlo, "SF Mono", Consolas, monospace';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    ASSETS.forEach((asset, i) => {
      pen.fillStyle = asset === called ? '#ffc04a' : called ? '#4a2206' : '#a85312';
      pen.fillText(asset, 154 + i * 307, 94);
    });
    this.map.needsUpdate = true;
  }
}
