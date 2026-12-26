import {
  AgXToneMapping,
  Color,
  FogExp2,
  HalfFloatType,
  type Mesh,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  Scene,
  SpotLight,
  Texture,
  Vector2,
  type Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { at } from './places';

const FINISH = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, dark: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; uniform float dark; varying vec2 vUv;
    float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c = clamp((c - .5) * 1.34 + .5 - .055, 0., 1.);
      c.g += .085 * max(0., c.r - c.g);
      c.r *= .965;
      float grey = dot(c, vec3(.2126, .7152, .0722));
      c = max(vec3(0.), mix(vec3(grey), c, 1.08));
      vec2 q = vUv - .5;
      c *= 1. - .62 * smoothstep(.28, .95, length(q * vec2(1.05, 1.)) * 1.25);
      c += (grain(gl_FragCoord.xy) - .5) * .022;
      gl_FragColor = vec4(c * (1. - dark), 1.);
    }`,
};

/** Renderer, camera, lights and film finish. Knows nothing about the game. */
export class Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(49.4, 16 / 9, 0.05, 40);
  readonly renderer: WebGLRenderer;
  readonly pendant = new SpotLight('#ffc98a', 19, 6, 1.12, 0.65, 1.6);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly finish = new ShaderPass(FINISH);
  private readonly watcher: ResizeObserver;
  private sharpness = 1.75;

  constructor(private readonly host: HTMLElement, private readonly lost: () => void = () => undefined) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = AgXToneMapping;
    this.renderer.toneMappingExposure = 1.45;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:manipulation';
    this.renderer.domElement.addEventListener('webglcontextlost', this.lost);
    host.appendChild(this.renderer.domElement);
    this.scene.background = new Color('#0a0607');
    this.scene.fog = new FogExp2(new Color(0.075, 0.034, 0.016), 0.03);
    this.composer = new EffectComposer(this.renderer, new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(new Vector2(4, 4), 0.2, 0.5, 1.25);
    for (const pass of [new RenderPass(this.scene, this.camera), this.bloom, new OutputPass(), this.finish]) this.composer.addPass(pass);
    this.addLights();
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(host);
    this.resize();
  }

  private addLights(): void {
    const spot = (colour: string, power: number, from: Vector3, to: Vector3, angle: number): SpotLight => {
      const light = new SpotLight(colour, power, 0, angle, 0.8, 1.8);
      light.position.copy(from);
      light.target.position.copy(to);
      this.scene.add(light, light.target);
      return light;
    };
    this.pendant.position.set(0, 2.5, 0);
    this.pendant.castShadow = true;
    this.pendant.shadow.mapSize.set(2048, 2048);
    this.pendant.shadow.bias = -0.0004;
    this.pendant.shadow.normalBias = 0.012;
    this.pendant.shadow.radius = 5;
    this.pendant.shadow.camera.near = 0.4;
    this.scene.add(this.pendant, this.pendant.target);
    spot('#ffd9b0', 1.35, at(0.7, -2.5, 2.7), at(0, 0.8, 1.1), 0.75).decay = 0;
    spot('#7f9cff', 0.65, at(-2.6, -1.2, 2.5), at(0, 0.6, 1.1), 0.7).decay = 0;
    spot('#ffa050', 24, at(-2.4, 2.7, 3.0), at(-0.6, 0.3, 1.2), 0.62);
    spot('#ff6a4a', 17, at(2.7, 2.6, 3.0), at(0.8, 0.3, 1.2), 0.62);
    const bounce = new PointLight('#ff9d5a', 0.5, 2.4, 1.5);
    bounce.position.copy(at(0, 0, 1.02));
    this.scene.add(bounce);
  }

  /** Hands the scene's pictures to the graphics card one at a time, with a breath between, so the page never freezes. */
  async fill(): Promise<void> {
    const pictures = new Set<Texture>();
    this.scene.traverse((node) => {
      for (const material of [(node as Mesh).material ?? []].flat()) {
        for (const value of Object.values(material)) if (value instanceof Texture) pictures.add(value);
      }
    });
    for (const picture of pictures) {
      this.renderer.initTexture(picture);
      await new Promise((done) => setTimeout(done));
    }
  }

  /** Lights the players with a picture of the finished room, taken from the middle of the table. */
  bakeSurroundings(position: Vector3): void {
    const maker = new PMREMGenerator(this.renderer);
    const map = maker.fromScene(this.scene, 0.02, 0.05, 30, { size: 256, position });
    this.scene.environment = map.texture;
    this.scene.environmentIntensity = 1.35;
    maker.dispose();
  }

  private resize(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, this.sharpness);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Prepares every shader up front, as the film finish will use them, so the first game does not stutter. */
  async warm(): Promise<void> {
    this.renderer.setRenderTarget(this.composer.renderTarget1);
    const ready = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    await ready;
  }

  /** Vertical field of view that keeps the scene's width on narrow screens. */
  lens(wideDegrees: number): number {
    const half = Math.tan((wideDegrees * Math.PI) / 360) / Math.max(Math.min(this.camera.aspect, 16 / 9), 0.5);
    return Math.min(88, (Math.atan(half) * 360) / Math.PI);
  }

  /** sharpness caps the pixel ratio; plain skips the shadows. */
  setQuality(sharpness: number, glow: boolean, plain: boolean): void {
    this.sharpness = sharpness;
    this.bloom.enabled = glow;
    this.pendant.castShadow = !plain;
    this.resize();
  }

  setDark(amount: number): void {
    this.finish.uniforms.dark!.value = amount;
  }

  render(now: number): void {
    this.finish.uniforms.time!.value = now % 10;
    this.composer.render();
  }

  dispose(): void {
    // Giving the graphics back ourselves is not losing them.
    this.renderer.domElement.removeEventListener('webglcontextlost', this.lost);
    this.watcher.disconnect();
    this.composer.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
