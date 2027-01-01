/**
 * The one account that pays every table's deposit. Run it after deploying, with the key that may upgrade the program.
 *   ADMIN_KEY=... npm run bar                 opens the bar if needed, and says what it holds
 *   ADMIN_KEY=... FLOAT=0.05 npm run bar      the SOL it starts with. Each open table borrows about 0.00005
 *   ADMIN_KEY=... CLOSE=1 npm run bar         brings it home and gives the SOL back
 */
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction, type TransactionInstruction } from '@solana/web3.js';
import { PROGRAM_ID, VALIDATOR } from '../src/chain/config';
import { barPda, delegationPdas } from '../src/chain/pdas';
import { openProgram } from '../src/chain/program';
import { openRollup } from '../src/chain/rollup';
import { send } from '../src/chain/send';
import { adminKey, pause, run, say } from './node';

const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const base = new Connection(process.env.BASE_RPC || 'https://rpc.magicblock.app/devnet', 'confirmed');
const program = openProgram();
const bar = barPda();

const build = (name: string, accounts: Record<string, PublicKey>): Promise<TransactionInstruction> => {
  const method = program.methods[name];
  if (!method) throw new Error(`The program has no ${name}`);
  return method().accountsPartial(accounts).instruction();
};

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

async function close(admin: Keypair): Promise<void> {
  const rollup = await openRollup(admin);
  await send({ connection: rollup, signer: admin, instructions: [await build('bringHome', { admin: admin.publicKey, bar })], name: 'home' });
  for (let tries = 0; tries < 60 && !(await base.getAccountInfo(bar))?.owner.equals(PROGRAM_ID); tries += 1) await pause(1000);
  const signature = await sendAndConfirmTransaction(base, new Transaction().add(await build('closeBar', { admin: admin.publicKey, bar })), [admin], { commitment: 'confirmed' });
  say(`The bar is closed and its SOL is back: ${signature}`);
}

run(async () => {
  if (process.env.CLOSE) return close(adminKey());
  if (!(await base.getAccountInfo(bar))) await open(adminKey(), Math.round(Number(process.env.FLOAT ?? 0.05) * LAMPORTS_PER_SOL));
  const rollup = await openRollup(Keypair.generate());
  for (let tries = 0; tries < 30; tries += 1) {
    const info = await rollup.getAccountInfo(bar);
    if (info) return say(`On the rollup the bar holds ${info.lamports / LAMPORTS_PER_SOL} SOL and has finished ${info.data.readBigUInt64LE(40)} games.`);
    await pause(1000);
  }
  throw new Error('The rollup has not picked up the bar yet.');
});
