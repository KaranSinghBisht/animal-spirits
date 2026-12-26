import { Group } from 'three';
import { Audio } from './audio';
import { loadParts } from './assets';
import { Board } from './board';
import { CameraRig, SHOTS } from './camera';
import { type Card, Printer } from './cards';
import { Dealer } from './dealer';
import type { Model } from './actor';
import { YourFan } from './held';
import { Motion, Spring } from './motion';
import { type Kit, Place } from './place';
import { at, SEATS } from './places';
import { Pot } from './pot';
import { loadRoom, type Room } from './room';
import { Quality } from './quality';
import { loadSkin } from './skin';
import { Stage } from './stage';
import { Table } from './table';
import { ANIMALS, type Animal, type Asset, type BarOptions, type Player, type Seat, type View } from './types';

const HOUSE: readonly Animal[] = ['crab', 'swan', 'bear', 'bull'];

async function loadModel(name: string): Promise<Model> {
  const [parts, skin] = await Promise.all([loadParts(name), loadSkin(name)]);
  return { parts, skin };
}

/** Everything in the scene, loaded and wired together. The acts in acts.ts move it. */
export class World {
  readonly motion = new Motion();
  readonly stage: Stage;
  readonly rig: CameraRig;
  readonly audio = new Audio();
  readonly printer = new Printer();
  readonly pot = new Pot();
  readonly board = new Board();
  readonly yours = new YourFan(this.printer);
  readonly loose = new Group();
  readonly pile: Card[] = [];
  readonly dip = new Spring(-0.6, 60, 14);
  places!: [Place, Place, Place, Place];
  table!: Table;
  dealer!: Dealer;
  room!: Room;
  /** The cards of the latest play, still face down on the pile. */
  last: Card[] = [];
  called: Asset | null = null;
  view: View = 'lobby';
  private frame = 0;
  private then = performance.now();
  private spare?: ReturnType<typeof setInterval>;
  private gone = false;
  /** A game has been played here since the seats were last filled. */
  used = false;
  readonly quality: Quality;

  constructor(host: HTMLElement, { lost, lite }: BarOptions = {}) {
    this.stage = new Stage(host, lost);
    this.quality = new Quality(this, host.dataset.quality === 'full', lite);
    this.rig = new CameraRig(this.stage.camera, this.motion, (wide) => this.stage.lens(wide));
  }

  async load(): Promise<void> {
    const [room, props, ...models] = await Promise.all([loadRoom(), loadModel('props'), ...ANIMALS.map(loadModel)]);
    if (this.gone) return new Promise(() => undefined);
    const { scene } = this.stage;
    this.room = room;
    scene.add(room.root, this.board.mesh);
    await this.stage.fill();
    if (this.gone) return new Promise(() => undefined);
    this.stage.bakeSurroundings(at(0, 0, 1.45));
    const kit: Kit = { models: Object.fromEntries(ANIMALS.map((a, i) => [a, models[i]])) as Record<Animal, Model>, props, printer: this.printer };
    this.table = new Table(props.parts, props.skin);
    this.dealer = new Dealer(props.parts, props.skin, this.printer);
    this.places = SEATS.map((seat) => new Place(seat, kit, scene)) as World['places'];
    scene.add(this.table.root, this.dealer.root, this.pot.root, this.loose, this.yours.root);
    this.fill(HOUSE.map((animal) => ({ animal, hats: [] })));
    this.idle();
    this.quality.begin();
    await this.stage.fill();
    if (this.gone) return;
    await this.stage.warm();
    if (!this.gone) await this.start();
  }

  /** The lobby: everyone sits with a hand of cards, waiting for a game. */
  idle(): void {
    for (const place of this.places) for (let i = 0; i < 5; i += 1) place.fan.add();
    this.setView('lobby');
    this.rig.cut(SHOTS.lobby);
  }

  /** Four fresh animals at an untouched table: no hats, no cards, nobody staring, no floor open. */
  fill(players: readonly Player[]): void {
    SEATS.forEach((seat) => {
      const player = players[seat];
      if (player) this.places[seat].fill(player);
    });
    this.clearCards();
    this.pot.reset();
    this.dealer.settle();
    this.room.crowd.stare(null);
    this.audio.halt('ring');
    this.audio.hush(false);
    this.rig.shake = 0;
    this.rig.drop.set(0);
    this.used = false;
  }

  call(asset: Asset | null): void {
    this.called = asset;
    this.board.show(asset);
    if (asset) this.table.call(asset);
    else this.table.clear();
  }

  /** Chooses between seeing yourself and seeing through your own eyes. */
  setView(view: View): void {
    this.view = view;
    this.rig.orbit = view === 'lobby' ? 1 : view === 'wide' ? 0.35 : 0;
    this.showYourself(false);
    this.dip.goal = view === 'seat' ? 0 : -0.55;
  }

  /** Your own animal is hidden while you look through its eyes, unless the camera has gone elsewhere. */
  showYourself(away: boolean): void {
    const inside = !away && (this.view === 'seat' || this.view === 'table');
    this.places[0].setFirstPerson(inside);
    this.places[0].fan.root.visible = !inside;
    this.yours.root.visible = inside;
  }

  clearCards(): void {
    for (const card of this.pile.splice(0)) card.removeFromParent();
    this.last = [];
    this.yours.clear();
    for (const place of this.places) place.fan.clear();
  }

  alive(): Seat[] {
    return SEATS.filter((seat) => !this.places[seat].out);
  }

  /** Settles once the first frames are on screen. */
  private start(): Promise<void> {
    const loop = (time: number): void => {
      this.frame = requestAnimationFrame(loop);
      this.quality.watch(time);
      this.tick(time);
      this.stage.render(this.motion.now);
    };
    this.frame = requestAnimationFrame(loop);
    // A hidden tab gets no frames; keep the story moving so nobody waits on it forever.
    this.spare = setInterval(() => document.hidden && this.tick(performance.now()), 250);
    return this.motion.wait(60);
  }

  private tick(time: number): void {
    const dt = this.motion.update(Math.min(0.3, Math.max(0, (time - this.then) / 1000)));
    this.then = time;
    const { now } = this.motion;
    for (const place of this.places) place.update(dt, now);
    this.dealer.update(dt, now);
    this.table.update(now, dt);
    this.room.crowd.update(dt, now);
    this.yours.update(dt);
    this.yours.root.position.copy(at(0, -0.9, 1.25)).y += this.dip.update(dt) + Math.sin(now * 1.3) * 0.002;
    const me = this.places[0].actor;
    if (me && !this.places[0].out && this.view === 'seat') me.pose.rise.goal = this.dip.goal * 0.5;
    this.rig.update(dt, now);
  }

  dispose(): void {
    this.gone = true;
    cancelAnimationFrame(this.frame);
    if (this.spare) clearInterval(this.spare);
    this.motion.stop();
    this.audio.dispose();
    this.stage.dispose();
    this.printer.dispose();
  }
}
