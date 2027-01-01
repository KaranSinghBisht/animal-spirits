import type { Program } from '@coral-xyz/anchor';
import type { Connection, PublicKey } from '@solana/web3.js';
import { PROGRAM_ID } from './config';
import { decodeTable, finishedWith, type TableState } from './state';

/** Enough to make room for this visitor and a few after them, without keeping them waiting. */
const AT_ONCE = 12;

/**
 * Tables that nobody needs any more but that still hold their deposits. The crank clears almost all of them. It can't
 * if it was never asked to, or if two friends sat down in the same moment and each told it about a table without the other.
 */
export async function leftovers(rollup: Connection, program: Program, now: number): Promise<{ key: PublicKey; table: TableState }[]> {
  const found = await rollup.getProgramAccounts(PROGRAM_ID, { filters: [{ memcmp: program.coder.accounts.memcmp('table') }] });
  const old = found.flatMap(({ pubkey, account }) => {
    const table = readable(program, account.data);
    return table && finishedWith(table, now) ? [{ key: pubkey, table }] : [];
  });
  // In no particular order, so visitors who arrive together don't all clear the same ones.
  return old.map((one) => ({ one, at: Math.random() })).sort((a, b) => a.at - b.at).slice(0, AT_ONCE).map(({ one }) => one);
}

function readable(program: Program, data: Buffer): TableState | null {
  try {
    return decodeTable(program, data);
  } catch {
    return null; // Written by an older version of the program.
  }
}
