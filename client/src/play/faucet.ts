import { LAMPORTS_PER_SOL } from '@solana/web3.js';
import type { Game } from '../chain/game';
import { Told } from '../chain/sturdy';

/** Rent and fees for one sitting. Most of it comes back when the table closes. */
const ENOUGH = 0.03 * LAMPORTS_PER_SOL;
const WAIT_MS = 25_000;

/** Asks our own small server function for devnet SOL if this browser's key has run low. */
export async function fundGuest(game: Game): Promise<void> {
  if ((await game.base.getBalance(game.host)) >= ENOUGH) return;
  const response = await fetch('/api/fund', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to: game.host.toBase58() }),
  });
  if (!response.ok) {
    const said = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new Told(typeof said?.error === 'string' ? said.error : 'The bar could not lend you devnet SOL. Try again in a minute.');
  }
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    if ((await game.base.getBalance(game.host)) >= ENOUGH) return;
    await new Promise((done) => setTimeout(done, 800));
  }
  throw new Told('Devnet is slow to answer. Try again in a moment.');
}
