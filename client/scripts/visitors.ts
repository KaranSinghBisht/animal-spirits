/**
 * How real visitors' games went, read from the chain: who sat down, how far each table got, and whether it was paid out.
 *   npm run visitors            since the launch
 *   SINCE=2026-12-26 npm run visitors
 */
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { BASE_RPC, PROGRAM_ID, SPARE_RPC } from '../src/chain/config';
import { openProgram } from '../src/chain/program';
import { openRollup } from '../src/chain/rollup';
import { decodeTable, PHASE, type TableState } from '../src/chain/state';
import { sturdyFetch } from '../src/chain/sturdy';
import { say } from './node';

const LAUNCH = '2026-12-22T09:15:00Z';
const AT_ONCE = 6;
const PHASES = Object.fromEntries(Object.entries(PHASE).map(([name, value]) => [value, name]));

/** Runs jobs a few at a time, so a public server isn't flooded. */
async function each<T, R>(items: readonly T[], job: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let index = next++; index < items.length; index = next++) results[index] = await job(items[index] as T);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}

const ist = (seconds: number): string => new Date(seconds * 1000 + 19_800_000).toISOString().slice(5, 19).replace('T', ' ');

function describe(state: TableState | null): string {
  if (!state) return 'gone';
  return `${PHASES[state.phase]} round ${state.round} alive ${state.alive.map(Number).join('')} calls ${state.calls.join('')} settled ${state.settled}`;
}

/** The table's own clock says when it last moved. An attended game takes about three minutes; an abandoned one waits a minute per turn. */
function lasted(state: TableState | null, sat: number): string {
  return state?.nextAt ? `${Math.round((state.nextAt - sat) / 6) / 10} min` : 'never dealt';
}

async function main(): Promise<void> {
  const since = Date.parse(process.env.SINCE ?? LAUNCH) / 1000;
  const urls = [SPARE_RPC, BASE_RPC];
  const base = new Connection(SPARE_RPC, { commitment: 'confirmed', disableRetryOnRateLimit: true, fetch: sturdyFetch(urls) as never });
  const rollup = await openRollup(Keypair.generate());
  const program = openProgram(base);
  const recent = (await base.getSignaturesForAddress(PROGRAM_ID, { limit: 1000 })).filter((row) => (row.blockTime ?? 0) > since && !row.err);
  const seats = await each(recent, async (row) => {
    // MagicBlock's own commits use a newer transaction format this library can't read. They are never a buy-in.
    const tx = await base.getTransaction(row.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }).catch(() => null);
    if (!tx?.meta?.logMessages?.some((line) => line.endsWith('Instruction: Sit'))) return null;
    return { at: row.blockTime ?? 0, host: tx.transaction.message.staticAccountKeys[0] as PublicKey, keys: tx.transaction.message.staticAccountKeys };
  });
  const lines = await each(seats.filter((seat) => seat !== null), async ({ at, host, keys }) => {
    const infos = await rollup.getMultipleAccountsInfo(keys);
    const read = (data: Buffer): TableState | null => { try { return decodeTable(program, data); } catch { return null; } };
    const found = infos.map((info, index) => ({ key: keys[index] as PublicKey, state: info?.data.length ? read(info.data) : null })).find((entry) => entry.state);
    const moves = found ? await rollup.getSignaturesForAddress(found.key, { limit: 1000 }).catch(() => []) : [];
    return { at, line: `${ist(at)}  ${host.toBase58().slice(0, 6)}  ${found?.key.toBase58() ?? '------'}  ${describe(found?.state ?? null)}  ${lasted(found?.state ?? null, at)}  rollup txs ${moves.length}` };
  });
  for (const { line } of lines.sort((a, b) => a.at - b.at)) say(line);
  process.exit(0);
}

main().catch((error: unknown) => {
  say(`FAILED: ${error instanceof Error ? error.message : 'unknown'}`);
  process.exit(1);
});
