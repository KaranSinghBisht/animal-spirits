/**
 * For filming: plays a real devnet game with a fresh key until only you and one rival are left,
 * then writes the key and table to the file in OUT so the filmed browser can take over the same seat.
 *   ADMIN_KEY=... OUT=../.secrets/duel-1.json npm run duel
 */
import { Keypair, LAMPORTS_PER_SOL, sendAndConfirmTransaction, SystemProgram, Transaction } from '@solana/web3.js';
import { writeFileSync } from 'node:fs';
import { Game } from '../src/chain/game';
import { type HandState, PHASE, type TableState } from '../src/chain/state';
import { adminKey, say } from './node';
import { choose } from './player';

const memory = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) } });

async function main(): Promise<void> {
  const out = process.env.OUT;
  if (!out) throw new Error('Set OUT to the file that receives the seat');
  const admin = adminKey();
  const game = new Game(Keypair.generate());
  const loan = SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: game.host, lamports: 0.06 * LAMPORTS_PER_SOL });
  await Promise.all([game.signIn(), sendAndConfirmTransaction(game.base, new Transaction().add(loan), [admin], { commitment: 'confirmed' })]);
  const table = await game.sitDown([3, 2, 0, 1]);
  await game.start();
  let hand: HandState | null = null;
  let busy = false;
  const act = async (state: TableState): Promise<void> => {
    if (busy || !hand || hand.round !== state.round || state.phase !== PHASE.turn || state.turn !== 0) return;
    busy = true;
    const choice = choose(state, hand);
    await (choice === 'call' ? game.call() : game.play(choice)).catch((error: Error) => say(`refused: ${error.message}`));
    busy = false;
  };
  const look = (state: TableState): void => {
    const left = state.alive.filter(Boolean).length;
    if (!state.alive[0]) { say('out'); process.exit(2); }
    if (left === 2 && state.phase === PHASE.dealing) {
      writeFileSync(out, JSON.stringify({ key: Array.from(game.key.secretKey), table: table.toBase58() }), { mode: 0o600 });
      say(`ready ${JSON.stringify({ calls: state.calls, alive: state.alive })}`);
      process.exit(0);
    }
    void act(state);
  };
  game.watch({ hand: (next) => { hand = next; if (game.state) look(game.state); }, table: look });
}

main().catch((error: unknown) => { say(error instanceof Error ? error.message : 'failed'); process.exit(1); });
