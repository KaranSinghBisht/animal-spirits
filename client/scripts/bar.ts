/**
 * The one account that pays every table's deposit. Run it after deploying, with the key that may upgrade the program.
 *   ADMIN_KEY=... npm run bar                 opens the bar if needed, and says what it holds
 *   ADMIN_KEY=... FLOAT=0.05 npm run bar      the SOL it starts with. Each open table borrows about 0.00005
 *   ADMIN_KEY=... TOPUP=0.05 npm run bar      adds SOL to a bar that is already open
 *   ADMIN_KEY=... CLOSE=1 npm run bar         brings it home and gives the SOL back
 *   NETWORK=mainnet before any of these       the other network than the one in deployed.json
 */
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction, type TransactionInstruction } from '@solana/web3.js';
import { DELEGATION_PROGRAM, NETWORK, NETWORKS, PROGRAM_ID, VALIDATOR } from '../src/chain/config';
import { barPda, delegationPdas } from '../src/chain/pdas';
import { openProgram } from '../src/chain/program';
import { openRollup } from '../src/chain/rollup';
import { send } from '../src/chain/send';
import { adminKey, pause, run, say } from './node';
import { topUp } from './topup';

const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
/** From the program: what it keeps back for tables, and what a new player's record of hats takes for good. */
const FOR_TABLES = 25_000_000;
const RECORD = 3_712;
/** A slip of the keyboard shouldn't send more than this. */
const MOST_SOL = 1;
const base = new Connection(process.env.BASE_RPC || NETWORKS[NETWORK].solana, 'confirmed');
const program = openProgram();
const bar = barPda();

const build = (name: string, accounts: Record<string, PublicKey>): Promise<TransactionInstruction> => {
  const method = program.methods[name];
  if (!method) throw new Error(`The program has no ${name}`);
  return method().accountsPartial(accounts).instruction();
};

function lamportsIn(name: string, usual?: string): number {
  const sol = Number(process.env[name] || usual);
  if (!(sol > 0 && sol <= MOST_SOL)) throw new Error(`${name} is the SOL to send: more than 0, and at most ${MOST_SOL}.`);
  return Math.round(sol * LAMPORTS_PER_SOL);
}

async function open(admin: Keypair, float: number): Promise<void> {
  const [programData] = PublicKey.findProgramAddressSync([PROGRAM_ID.toBytes()], LOADER);
  const { buffer, record, metadata } = delegationPdas(bar);
  const steps = new Transaction().add(
    await build('openBar', { admin: admin.publicKey, bar, program: PROGRAM_ID, programData }),
    SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: bar, lamports: float }),
    await build('lendBar', { admin: admin.publicKey, bar, validator: VALIDATOR, bufferBar: buffer, delegationRecordBar: record, delegationMetadataBar: metadata }),
  );
  const before = await base.getBalance(admin.publicKey);
  const signature = await sendAndConfirmTransaction(base, steps, [admin], { commitment: 'confirmed' });
  say(`Opened and lent to the rollup: ${signature}`);
  say(`It took ${(before - (await base.getBalance(admin.publicKey))) / LAMPORTS_PER_SOL} SOL, of which ${float / LAMPORTS_PER_SOL} is the float.`);
}

async function add(admin: Keypair, lamports: number): Promise<void> {
  if (!(await base.getAccountInfo(bar))?.owner.equals(DELEGATION_PROGRAM)) throw new Error('The bar isn’t lent to the rollup, so there is nothing to add to.');
  const rollup = await openRollup(Keypair.generate());
  const held = async (): Promise<number> => (await rollup.getAccountInfo(bar))?.lamports ?? 0;
  const [before, mine] = await Promise.all([held(), base.getBalance(admin.publicKey)]);
  if (!before) throw new Error('The rollup doesn’t show the bar right now, so nothing was sent. Try again in a minute.');
  const signature = await sendAndConfirmTransaction(base, new Transaction().add(topUp(admin.publicKey, bar, lamports)), [admin], { commitment: 'confirmed' });
  say(`Sent ${lamports / LAMPORTS_PER_SOL} SOL: ${signature}`);
  say(`It took ${(mine - (await base.getBalance(admin.publicKey))) / LAMPORTS_PER_SOL} SOL with fees.`);
  // Tables open and close meanwhile, so the bar never rises by exactly this much.
  for (let tries = 0; tries < 60; tries += 1) {
    if ((await held()) > before + lamports / 2) return;
    await pause(1000);
  }
  throw new Error('It was sent, but the rollup doesn’t show it yet. Look again before sending more.');
}

async function close(admin: Keypair): Promise<void> {
  const owner = (await base.getAccountInfo(bar))?.owner;
  if (!owner) throw new Error('There is no bar to close.');
  // If closing it failed last time, it is home already.
  if (!owner.equals(PROGRAM_ID)) {
    const rollup = await openRollup(admin);
    await send({ connection: rollup, signer: admin, instructions: [await build('bringHome', { admin: admin.publicKey, bar })], name: 'home' });
  }
  for (let tries = 0; tries < 60 && !(await base.getAccountInfo(bar))?.owner.equals(PROGRAM_ID); tries += 1) await pause(1000);
  const signature = await sendAndConfirmTransaction(base, new Transaction().add(await build('closeBar', { admin: admin.publicKey, bar })), [admin], { commitment: 'confirmed' });
  say(`The bar is closed and its SOL is back: ${signature}`);
}

run(async () => {
  // BASE_RPC may be left over from something else, and SOL must not be spent on the wrong network.
  if ((await base.getGenesisHash()) !== NETWORKS[NETWORK].genesis) throw new Error(`BASE_RPC is not ${NETWORKS[NETWORK].called}. Nothing was sent.`);
  say(`On ${NETWORKS[NETWORK].called}, the bar of ${PROGRAM_ID.toBase58()}`);
  if (process.env.CLOSE) return close(adminKey());
  if (process.env.TOPUP) await add(adminKey(), lamportsIn('TOPUP'));
  else if (!(await base.getAccountInfo(bar))) await open(adminKey(), lamportsIn('FLOAT', '0.05'));
  const rollup = await openRollup(Keypair.generate());
  for (let tries = 0; tries < 30; tries += 1) {
    const info = await rollup.getAccountInfo(bar);
    if (info) {
      say(`On the rollup the bar holds ${info.lamports / LAMPORTS_PER_SOL} SOL and has finished ${info.data.readBigUInt64LE(40)} games.`);
      return say(`That is room for about ${Math.max(0, Math.floor((info.lamports - FOR_TABLES) / RECORD))} more new players. Top it up before it runs out.`);
    }
    await pause(1000);
  }
  throw new Error('The rollup has not picked up the bar yet.');
});
