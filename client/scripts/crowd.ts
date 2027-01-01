/**
 * A rush: many new guests sit down at the same moment, are dealt in and play one card.
 *   GUESTS=12 npm run crowd
 * It exits 1 if anyone was turned away. All of them share this machine's address, so public servers are stricter than with real visitors.
 */
import { Keypair } from '@solana/web3.js';
import { Game } from '../src/chain/game';
import { type HandState, PHASE } from '../src/chain/state';
import { explain } from '../src/chain/sturdy';
import { pause, pretendStorage, run, say } from './node';
import { choose } from './player';

const TURN_MS = 45_000;
const STEPS = ['sign in', 'open a table', 'deal', 'first cards', 'play a card'] as const;
type Times = Partial<Record<(typeof STEPS)[number], number>>;
pretendStorage();

/** Resolves on the guest's first turn, with cards in hand. */
function firstTurn(game: Game): Promise<number | 'call'> {
  return Promise.race([
    new Promise<number | 'call'>((done) => {
      let hand: HandState | null = null;
      const look = (): void => {
        const { state } = game;
        if (state?.phase === PHASE.turn && state.turn === 0 && hand?.round === state.round) done(choose(state, hand));
      };
      game.watch(0, { table: look, hand: (next) => { hand = next; look(); } });
    }),
    pause(TURN_MS).then(() => Promise.reject(new Error('no turn came'))),
  ]);
}

async function guest(): Promise<{ times: Times; problem?: string }> {
  const game = new Game(Keypair.generate());
  const times: Times = {};
  const step = async <T>(name: (typeof STEPS)[number], job: () => Promise<T>): Promise<T> => {
    const began = performance.now();
    const result = await job();
    times[name] = performance.now() - began;
    return result;
  };
  try {
    await step('sign in', () => game.signIn());
    await step('open a table', () => game.open([3, 2, 0, 1]));
    await step('deal', () => game.deal());
    const move = await step('first cards', () => firstTurn(game));
    await step('play a card', () => (move === 'call' ? game.call() : game.play(move)));
    return { times };
  } catch (error) {
    const failed = STEPS.find((name) => times[name] === undefined);
    return { times, problem: `${failed}: ${explain(error)} (${error instanceof Error ? error.message.slice(0, 120) : 'unknown'})` };
  } finally {
    game.unwatch();
  }
}

run(async () => {
  const count = Number(process.env.GUESTS ?? 8);
  const guests = await Promise.all(Array.from({ length: count }, guest));
  for (const name of STEPS) {
    const all = guests.map(({ times }) => times[name]).filter((time) => time !== undefined).sort((a, b) => a - b);
    const at = (share: number): string => `${Math.round(all[Math.floor((all.length - 1) * share)] ?? 0)}`.padStart(6);
    say(`${name.padEnd(12)} ${String(all.length).padStart(3)}/${count}   median ${at(0.5)} ms   slowest ${at(1)} ms`);
  }
  const problems = guests.flatMap(({ problem }) => problem ?? []);
  for (const problem of problems) say(`TURNED AWAY  ${problem}`);
  if (problems.length) throw new Error('Not everyone got to play');
});
