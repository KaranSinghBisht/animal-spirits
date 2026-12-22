import { createBar } from './index';
import type { Asset, Player, Seat } from './types';

/** A test bench: every move the bar can make, on buttons, with no blockchain behind it. */
const host = document.getElementById('bar');
const panel = document.getElementById('panel');
if (!host || !panel) throw new Error('bar.html is missing its containers');

const bar = createBar(host);
const PLAYERS: [Player, Player, Player, Player] = [
  { animal: 'crab', hats: [] },
  { animal: 'swan', hats: [] },
  { animal: 'bear', hats: ['bull', 'crab'] },
  { animal: 'bull', hats: [] },
];
const HAND: Asset[] = ['SOL', 'BTC', 'ETH', 'GOLD', 'CASH'];
const chosen = new Set<number>();

async function round(): Promise<void> {
  await bar.seat(PLAYERS);
  await bar.view('seat');
  bar.callAsset('ETH');
  await bar.deal([5, 5, 5, 5], HAND);
  bar.turn(0);
  bar.setHonest([2, 4]);
  await bar.play(0, 2, [0, 2]);
  bar.turn(1);
  await bar.play(1, 1);
  bar.turn(2);
  bar.tell(2);
  await bar.play(2, 2);
  bar.turn(3);
  await bar.accuse(3, 2);
  await bar.flip(['ETH', 'GOLD'], true);
  await bar.ring(2);
  await bar.answer(2, true);
}

const who = (): Seat => Number((document.getElementById('who') as HTMLSelectElement).value) as Seat;
const ACTIONS: Record<string, () => unknown> = {
  'whole round': round,
  seat: () => bar.seat(PLAYERS),
  'seat, other animals': () => bar.seat([{ animal: 'bear', hats: [] }, { animal: 'crab', hats: ['bear'] }, { animal: 'bull', hats: [] }, { animal: 'swan', hats: [] }]),
  lobby: () => bar.view('lobby'),
  'seat view': () => bar.view('seat'),
  table: () => bar.view('table'),
  wide: () => bar.view('wide'),
  deal: () => bar.deal([5, 5, 5, 5], HAND),
  call: () => bar.callAsset('BTC'),
  turn: () => bar.turn(who()),
  play: () => bar.play(who(), 2),
  'play chosen': () => bar.play(0, chosen.size, [...chosen]).then(() => chosen.clear()),
  tell: () => bar.tell(who()),
  accuse: () => bar.accuse(who(), ((who() + 3) % 4) as Seat),
  flip: () => bar.flip(['BTC', 'SOL'], true),
  ring: () => bar.ring(who()),
  'wrong number': () => bar.answer(who(), false),
  'the floor opens': () => bar.answer(who(), true),
  win: () => bar.win(who()),
  peek: () => bar.peek(who()),
  unpeek: () => bar.unpeek(),
  'x3 speed': () => bar.setSpeed(3),
  'x1 speed': () => bar.setSpeed(1),
  lite: () => bar.setLite(true),
  full: () => bar.setLite(false),
};

const status = document.createElement('output');
for (const [name, action] of Object.entries(ACTIONS)) {
  const button = document.createElement('button');
  button.textContent = name;
  button.addEventListener('click', () => {
    const start = performance.now();
    status.textContent = `${name}…`;
    void Promise.resolve(action()).then(() => (status.textContent = `${name}: ${((performance.now() - start) / 1000).toFixed(2)} s`));
  });
  panel.append(button);
}
panel.append(status);
bar.onCard((index) => {
  if (!chosen.delete(index)) chosen.add(index);
  bar.setSelected([...chosen]);
});
bar.onRival((seat) => (status.textContent = `rival ${seat}`));
Object.assign(window, { bar, round });
void bar.ready.then(() => (document.body.dataset.ready = 'yes'));
