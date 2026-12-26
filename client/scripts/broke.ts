/**
 * Buys in four times with a brand-new key. The starter case holds three buy-ins, so the fourth
 * proves that a player who has lost everything is lent new cards instead of being turned away.
 * The first one has only what our own wallet lends, and must leave enough to be paid for a win.
 *   ADMIN_KEY=... npm run broke
 */
import { Keypair, LAMPORTS_PER_SOL, sendAndConfirmTransaction, SystemProgram, Transaction } from '@solana/web3.js';
import { Game } from '../src/chain/game';
import { LOAN } from '../src/chain/purse';
import { adminKey, say } from './node';

const memory = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) } });

const SITTINGS = 4;
/** A win opens up to three hat accounts of 165 bytes. A key itself takes no bytes, but Solana still wants its minimum kept. */
const HATS = 3;
const HAT_BYTES = 165;

async function main(): Promise<void> {
  const admin = adminKey();
  const game = new Game(Keypair.generate());
  const lend = async (lamports: number): Promise<void> => {
    const loan = SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: game.host, lamports });
    await sendAndConfirmTransaction(game.base, new Transaction().add(loan), [admin], { commitment: 'confirmed' });
  };
  const [hat, floor] = await Promise.all([HAT_BYTES, 0].map((bytes) => game.base.getMinimumBalanceForRentExemption(bytes))) as [number, number];
  await lend(LOAN);
  for (let sitting = 1; sitting <= SITTINGS; sitting += 1) {
    await game.sitDown(sitting % 2 ? [3, 2, 0, 1] : [0, 2, 3, 1]); // The same animals again would go back to the table already paid for.
    const [{ cards }, lamports] = await Promise.all([game.holdings(), game.base.getBalance(game.host)]);
    say(`sitting ${sitting}: seated, SOL cards left ${cards[0]}, ${(lamports / LAMPORTS_PER_SOL).toFixed(4)} SOL left`);
    if (sitting > 1) continue;
    if (lamports < HATS * hat + floor) throw new Error('The loan does not leave enough to be paid for a win. Raise LOAN in purse.ts.');
    await lend(0.1 * LAMPORTS_PER_SOL);
  }
  say('Never turned away.');
  process.exit(0);
}

main().catch((error: unknown) => { say(error instanceof Error ? error.message : 'failed'); process.exit(1); });
