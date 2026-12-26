import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { LOAN, ONE_GAME } from '../src/chain/purse.js';
import { sturdyFetch } from '../src/chain/sturdy.js';

/** Written out here because this file runs in Node as it is, and config.ts brings along a JSON file Node won't import. */
const SPARE_RPC = 'https://rpc.magicblock.app/devnet';

export interface FundRequest { to?: unknown }
export interface FundAnswer { status: number; signature?: string; error?: string }

/** Left in our wallet for its own rent and fees. */
const RESERVE = 5_000_000;
/** Phones on one mobile network often share an address, so this can't be tight. */
const PER_VISITOR = 12;
const WINDOW_MS = 60 * 60_000;
/** The developer's own machine is never limited. */
export const LOCAL = 'local';
const visits = new Map<string, number[]>();

/** The second place a page asks for devnet SOL, when the public faucet turns it away. Tops the key up to one game. */
export async function lend(body: FundRequest | null, visitor: string): Promise<FundAnswer> {
  const to = address(body?.to);
  if (!to) return { status: 400, error: 'That is not a Solana address.' };
  const funder = wallet(process.env.FUNDER_KEY);
  if (!funder) return { status: 503, error: 'The bar’s lending drawer is closed.' };
  try {
    const url = process.env.BASE_RPC || 'https://api.devnet.solana.com';
    const connection = new Connection(url, { commitment: 'confirmed', disableRetryOnRateLimit: true, fetch: sturdyFetch([url, SPARE_RPC]) as never });
    const [theirs, ours] = (await connection.getMultipleAccountsInfo([to, funder.publicKey])).map((account) => account?.lamports ?? 0) as [number, number];
    if (theirs >= ONE_GAME) return { status: 200 };
    const lamports = LOAN - theirs;
    if (ours < lamports + RESERVE) return { status: 503, error: 'The bar has lent out all its devnet SOL. Try again in an hour.' };
    if (visitor !== LOCAL && borrowed(visitor).length >= PER_VISITOR) return { status: 429, error: 'You have borrowed enough for this hour. Try again later.' };
    // Counted before it is sent, so a burst of requests can't slip past the limit together.
    const now = Date.now();
    visits.set(visitor, [...borrowed(visitor), now]);
    const loan = SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: to, lamports });
    // The page watches its own balance, so there is nothing to wait for here.
    const signature = await connection.sendTransaction(new Transaction().add(loan), [funder], { skipPreflight: true, maxRetries: 5 }).catch((error: unknown) => {
      visits.set(visitor, borrowed(visitor).filter((time) => time !== now));
      throw error;
    });
    return { status: 200, signature };
  } catch {
    return { status: 502, error: 'Devnet refused the loan. Try again in a minute.' };
  }
}

function wallet(secret: string | undefined): Keypair | null {
  if (!secret) return null;
  try {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret) as number[]));
  } catch {
    return null;
  }
}

function address(value: unknown): PublicKey | null {
  if (typeof value !== 'string' || value.length > 44) return null;
  try {
    const key = new PublicKey(value);
    return PublicKey.isOnCurve(key.toBytes()) ? key : null;
  } catch {
    return null;
  }
}

/** Kept in memory, so it is a speed bump rather than a wall. The wallet's own balance is the real cap. */
function borrowed(visitor: string): number[] {
  return (visits.get(visitor) ?? []).filter((time) => Date.now() - time < WINDOW_MS);
}
