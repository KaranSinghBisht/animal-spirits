import { DefaultLoadingManager } from 'three';
import { accuse, deal, flip, play, seat, tell, view } from './acts';
import { answer, peek, ring, unpeek, win } from './calls';
import { Picker } from './pick';
import type { Bar, CreateBar } from './types';
import { World } from './world';

export type { Animal, Asset, Bar, Player, Seat, View } from './types';
export { ANIMALS, ASSETS } from './types';

/** Runs one act after another, so a late card never lands in the middle of somebody's phone call. */
function inOrder(ready: Promise<void>): (act: () => Promise<void>) => Promise<void> {
  let tail: Promise<void> = ready;
  return (act) => {
    const next = tail.then(act);
    tail = next.catch(() => undefined);
    return next;
  };
}

/** Builds the 3D bar inside `host`. Every act waits for the models, so it is safe to call straight away. */
export const createBar: CreateBar = (host, options = {}) => {
  DefaultLoadingManager.onProgress = (_, loaded, total) => options.opening?.(loaded / total);
  const world = new World(host, options);
  const picker = new Picker(world);
  const ready = world.load();
  const act = inOrder(ready);
  const whenReady = (change: () => void): void => void ready.then(change);

  const bar: Bar = {
    ready,
    seat: (players) => {
      whenReady(() => world.call(null));
      return act(() => seat(world, players));
    },
    view: (name) => act(() => view(world, name)),
    deal: (counts, hand) => act(() => deal(world, counts, hand)),
    callAsset: (asset) => whenReady(() => world.call(asset)),
    turn: (who) => whenReady(() => world.table.mark(who)),
    play: (who, count, cards) => act(() => play(world, who, count, cards)),
    tell: (who) => whenReady(() => tell(world, who)),
    accuse: (by, against) => act(() => accuse(world, by, against)),
    flip: (cards, lied) => act(() => flip(world, cards, lied)),
    ring: (who) => act(() => ring(world, who)),
    answer: (who, fatal) => act(() => answer(world, who, fatal)),
    win: (who) => act(() => win(world, who)),
    peek: (who, begun) => act(() => {
      begun?.();
      return peek(world, who);
    }),
    unpeek: () => act(() => unpeek(world)),
    onCard: (listener) => void (picker.onSlot = listener),
    onRival: (listener) => {
      // Nobody leans over a rival's shoulder with a phone at their own ear.
      picker.onSeat = (seat) => {
        if (!world.places[0].phone.busy) listener(seat);
      };
    },
    setSelected: (indexes) => void (world.yours.selected = new Set(indexes)),
    setHonest: (indexes) => void (world.yours.honest = new Set(indexes)),
    setSpeed: (multiplier) => void (world.motion.speed = Math.max(0.1, multiplier)),
    setSound: (on) => world.audio.setOn(on),
    setLite: (on) => whenReady(() => world.quality.setLite(on)),
    dispose: () => {
      picker.dispose();
      world.dispose();
    },
  };
  return bar;
};
