/**
 * Who is at the tables right now, and how many games have been finished, read from the rollup.
 * Tables are cleared a few minutes after their game, so there is no longer history than the counter. No cards are readable here.
 *   npm run visitors
 */
import { Keypair } from '@solana/web3.js';
import { PROGRAM_ID } from '../src/chain/config';
import { barPda } from '../src/chain/pdas';
import { openProgram } from '../src/chain/program';
import { openRollup } from '../src/chain/rollup';
import { decodeTable, peopleAt, PHASE, type TableState } from '../src/chain/state';
import { run, say } from './node';

const GAMES_AT = 40;
const PHASES = Object.fromEntries(Object.entries(PHASE).map(([name, value]) => [value, name]));
const ist = (seconds: number): string => new Date(seconds * 1000 + 19_800_000).toISOString().slice(5, 19).replace('T', ' ');

run(async () => {
  const rollup = await openRollup(Keypair.generate());
  const program = openProgram();
  const [bar, accounts] = await Promise.all([rollup.getAccountInfo(barPda()), rollup.getProgramAccounts(PROGRAM_ID)]);
  if (!bar) throw new Error('The bar is not on the rollup.');
  const tables = accounts.flatMap(({ pubkey, account }): { key: string; table: TableState }[] => {
    try { return [{ key: pubkey.toBase58(), table: decodeTable(program, account.data) }]; } catch { return []; } // Another kind of account.
  });
  for (const { key, table } of tables.sort((a, b) => a.table.openedAt - b.table.openedAt)) {
    say(`${ist(table.openedAt)} IST  ${key}  ${peopleAt(table).length} people  ${PHASES[table.phase]} round ${table.round}  missed ${table.missed.join('')}`);
  }
  say(`${tables.length} tables open. ${bar.data.readBigUInt64LE(GAMES_AT)} games finished. The bar holds ${bar.lamports / 1e9} SOL.`);
});
