/**
 * Buys in four times with a brand-new key. The starter case holds three buy-ins, so the fourth
 * proves that a player who has lost everything is lent new cards instead of being turned away.
 *   ADMIN_KEY=... npm run broke
 */
import { Keypair, LAMPORTS_PER_SOL, sendAndConfirmTransaction, SystemProgram, Transaction } from '@solana/web3.js';
import { Game } from '../src/chain/game';
import { adminKey, say } from './node';

const memory = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) } });

const SITTINGS = 4;

async function main(): Promise<void> {
  const admin = adminKey();
  const game = new Game(Keypair.generate());
  const loan = SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: game.host, lamports: 0.1 * LAMPORTS_PER_SOL });
  await sendAndConfirmTransaction(game.base, new Transaction().add(loan), [admin], { commitment: 'confirmed' });
  for (let sitting = 1; sitting <= SITTINGS; sitting += 1) {
    await game.sitDown([3, 2, 0, 1]);
    const [{ cards }, lamports] = await Promise.all([game.holdings(), game.base.getBalance(game.host)]);
    say(`sitting ${sitting}: seated, SOL cards left ${cards[0]}, ${(lamports / LAMPORTS_PER_SOL).toFixed(4)} SOL left`);
  }
  say('Never turned away.');
  process.exit(0);
}

main().catch((error: unknown) => { say(error instanceof Error ? error.message : 'failed'); process.exit(1); });
