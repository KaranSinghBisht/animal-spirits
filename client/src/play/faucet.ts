import { Connection } from '@solana/web3.js';
import { SPARE_RPC } from '../chain/config';
import type { Game } from '../chain/game';
import { GIFT, ONE_GAME } from '../chain/purse';
import { Told } from '../chain/sturdy';

const FAUCET_PATIENCE_MS = 6000;
const LOAN_PATIENCE_MS = 25_000;
const LOOK_EVERY_MS = 500;

/**
 * Devnet SOL for this browser's key, if it has run low. MagicBlock's public faucet gives it away, so it is asked first.
 * Our own small server function lends the rest, from a wallet that can run dry.
 */
export async function fundGuest(game: Game): Promise<void> {
  if (await richEnough(game)) return;
  if ((await askFaucet(game)) && (await arrives(game, FAUCET_PATIENCE_MS))) return;
  await borrow(game);
  if (!(await arrives(game, LOAN_PATIENCE_MS))) throw new Told('Devnet is slow to answer. Try again in a moment.');
}

const richEnough = async (game: Game): Promise<boolean> => (await game.base.getBalance(game.host)) >= ONE_GAME;

async function askFaucet(game: Game): Promise<boolean> {
  const once = (url: unknown, init: RequestInit) => fetch(url as string, { ...init, signal: AbortSignal.timeout(FAUCET_PATIENCE_MS) });
  const faucet = new Connection(SPARE_RPC, { commitment: 'confirmed', disableRetryOnRateLimit: true, fetch: once as never });
  return faucet.requestAirdrop(game.host, GIFT).then(() => true, () => false);
}

async function borrow(game: Game): Promise<void> {
  const response = await fetch('/api/fund', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to: game.host.toBase58() }),
  }).catch(() => null);
  if (response?.ok) return;
  const said = (await response?.json().catch(() => null)) as { error?: unknown } | null | undefined;
  throw new Told(typeof said?.error === 'string' ? said.error : 'The bar could not lend you devnet SOL. Try again in a minute.');
}

async function arrives(game: Game, patience: number): Promise<boolean> {
  for (const until = Date.now() + patience; Date.now() < until; ) {
    if (await richEnough(game).catch(() => false)) return true;
    await new Promise((done) => setTimeout(done, LOOK_EVERY_MS));
  }
  return false;
}
