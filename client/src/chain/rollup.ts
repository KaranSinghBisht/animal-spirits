import { utils } from '@coral-xyz/anchor';
import { Connection, type Keypair, SYSVAR_CLOCK_PUBKEY } from '@solana/web3.js';
import nacl from 'tweetnacl';
import { TEE_RPC } from './config';
import { ROLLUP_BUSY, sturdyFetch, Told } from './sturdy';
import { setTableClock } from './time';

export const NO_ROLLUP = 'Your browser can’t reach MagicBlock’s private rollup, which deals the cards. Try again in a minute. If it keeps happening, an ad blocker or a work network may be in the way.';
const TRIES = 3;
const PATIENCE_MS = 8000;
const CLOCK_MS = 12_000;
const UNIX_TIME_AT = 32;

/** Signs in to the private rollup. It then shows this key only what this key may read. */
export async function openRollup(key: Keypair): Promise<Connection> {
  const token = await signIn(key);
  const url = new URL(TEE_RPC);
  url.searchParams.set('token', token);
  const socket = new URL(url);
  socket.protocol = 'wss:';
  const rollup = new Connection(url.toString(), {
    commitment: 'confirmed', wsEndpoint: socket.toString(), disableRetryOnRateLimit: true, fetch: sturdyFetch([url.toString()], { busy: ROLLUP_BUSY }) as never,
  });
  // Also proves that the rollup answers, before anyone pays for a table on it.
  await Promise.race([readClock(rollup), new Promise((_, late) => setTimeout(() => late(new Told(ROLLUP_BUSY)), CLOCK_MS))]);
  return rollup;
}

/** The rollup hands out a line of text, this key signs it, and gets a pass that lasts a month. */
async function signIn(key: Keypair): Promise<string> {
  const pubkey = key.publicKey.toBase58();
  const { challenge } = await ask(`/auth/challenge?pubkey=${pubkey}`);
  if (typeof challenge !== 'string' || !challenge) throw new Told(NO_ROLLUP);
  const signature = utils.bytes.bs58.encode(Buffer.from(nacl.sign.detached(new TextEncoder().encode(challenge), key.secretKey)));
  const { token } = await ask('/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pubkey, challenge, signature }),
  });
  if (typeof token !== 'string' || !token) throw new Told(NO_ROLLUP);
  return token;
}

async function ask(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  for (let tries = 0; tries < TRIES; tries += 1) {
    if (tries > 0) await new Promise((done) => setTimeout(done, 500 * tries));
    const answer = await fetch(`${TEE_RPC}${path}`, { ...init, signal: AbortSignal.timeout(PATIENCE_MS) }).catch(() => null);
    if (answer?.ok) return (await answer.json().catch(() => ({}))) as Record<string, unknown>;
  }
  throw new Told(NO_ROLLUP);
}

async function readClock(rollup: Connection): Promise<void> {
  const clock = await rollup.getAccountInfo(SYSVAR_CLOCK_PUBKEY);
  if (clock) setTableClock(Number(Buffer.from(clock.data).readBigInt64LE(UNIX_TIME_AT)));
}
