import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { sturdyFetch } from '../src/chain/sturdy.js';

export interface FundRequest { to?: unknown }
export interface FundAnswer { status: number; signature?: string; error?: string }

/** One sitting's rent and fees. Devnet SOL is free, but our wallet is not bottomless. */
const LOAN = 0.05 * LAMPORTS_PER_SOL;
const RICH_ENOUGH = 0.03 * LAMPORTS_PER_SOL;
const PER_VISITOR = 6;
const WINDOW_MS = 60 * 60_000;
/** The developer's own machine is never limited. */
export const LOCAL = 'local';
const visits = new Map<string, number[]>();

export async function lend(body: FundRequest | null, visitor: string): Promise<FundAnswer> {
  const to = address(body?.to);
  if (!to) return { status: 400, error: 'That is not a Solana address.' };
  const secret = process.env.FUNDER_KEY;
  if (!secret) return { status: 503, error: 'The bar’s lending drawer is closed.' };
  try {
    const url = process.env.BASE_RPC || 'https://api.devnet.solana.com';
    const connection = new Connection(url, { commitment: 'confirmed', disableRetryOnRateLimit: true, fetch: sturdyFetch([url, 'https://rpc.magicblock.app/devnet']) as never });
    if ((await connection.getBalance(to)) >= RICH_ENOUGH) return { status: 200 };
    if (visitor !== LOCAL && borrowed(visitor).length >= PER_VISITOR) return { status: 429, error: 'You have borrowed enough for this hour. Try again later.' };
    // Counted before it is sent, so a burst of requests can't slip past the limit together.
    const now = Date.now();
    visits.set(visitor, [...borrowed(visitor), now]);
    const funder = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret) as number[]));
    const loan = SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: to, lamports: LOAN });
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
