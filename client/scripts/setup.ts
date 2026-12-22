/** One-time devnet setup: nine tokens, the vault, the house's stake and the lookup table. Safe to run again. */
import { AddressLookupTableProgram, Connection, type Keypair, SystemProgram, type TransactionInstruction } from '@solana/web3.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { ATA_PROGRAM, BASE_RPC, CARD_DECIMALS, DELEGATION_PROGRAM, PROGRAM_ID, TOKEN_PROGRAM, VALIDATOR } from '../src/chain/config';
import { tokenAccount, vaultPda } from '../src/chain/pdas';
import { openProgram } from '../src/chain/program';
import { send } from '../src/chain/send';
import { adminKey, keepKey, pause, say } from './node';
import { createStore, giveMint, initMint, MINT_SIZE, nameToken } from './tokens';

const FILE = 'src/gen/deployed.json';
const GAMES = 100_000;
const CARDS = [['Animal Spirits SOL', 'asSOL'], ['Animal Spirits BTC', 'asBTC'], ['Animal Spirits ETH', 'asETH'], ['Animal Spirits Gold', 'asGOLD'], ['Animal Spirits Cash', 'asCASH']];
const HATS = [["Bear's Bowler", 'BOWLER'], ["Bull's Top Hat", 'TOPHAT'], ["Black Swan's Veil", 'VEIL'], ["Crab's Straw Boater", 'BOATER']];

const base = new Connection(BASE_RPC, 'confirmed');
const admin = adminKey();
const vault = vaultPda();

async function run(name: string, instructions: TransactionInstruction[], extra?: Keypair): Promise<void> {
  await send({ connection: base, signer: admin, instructions, name, layer: 'solana', ...(extra ? { extra: [extra] } : {}) });
  say(`${name}: done`);
}

async function mintToken(slot: string, decimals: number, label: string[]): Promise<Keypair> {
  const mint = keepKey(`mint-${slot}`);
  if (await base.getAccountInfo(mint.publicKey)) return mint;
  const lamports = await base.getMinimumBalanceForRentExemption(MINT_SIZE);
  const { publicKey } = admin;
  await run(`token ${label[1]}`, [
    SystemProgram.createAccount({ fromPubkey: publicKey, newAccountPubkey: mint.publicKey, lamports, space: MINT_SIZE, programId: TOKEN_PROGRAM }),
    initMint(mint.publicKey, decimals, publicKey),
    nameToken(mint.publicKey, publicKey, label[0] ?? '', label[1] ?? '', ''),
    giveMint(mint.publicKey, publicKey, vault),
  ], mint);
  return mint;
}

async function lookup(keys: Parameters<typeof AddressLookupTableProgram.extendLookupTable>[0]['addresses']): Promise<string> {
  const recentSlot = (await base.getSlot('finalized')) - 1;
  const authority = admin.publicKey;
  const [create, address] = AddressLookupTableProgram.createLookupTable({ authority, payer: authority, recentSlot });
  await run('lookup table', [create, AddressLookupTableProgram.extendLookupTable({ lookupTable: address, authority, payer: authority, addresses: keys })]);
  return address.toBase58();
}

async function main(): Promise<void> {
  const cards = [];
  for (const [index, label] of CARDS.entries()) cards.push(await mintToken(`card-${index}`, CARD_DECIMALS[index] ?? 0, label));
  const hats = [];
  for (const [index, label] of HATS.entries()) hats.push(await mintToken(`hat-${index}`, 0, label));
  const cardKeys = cards.map((mint) => mint.publicKey);
  const hatKeys = hats.map((mint) => mint.publicKey);
  const program = openProgram(base);
  if (!(await base.getAccountInfo(vault))) {
    await run('open the bar', [await program.methods.openBar!(cardKeys, hatKeys).accountsPartial({ admin: admin.publicKey, vault }).instruction()]);
    await run('vault accounts', cardKeys.map((mint) => createStore(admin.publicKey, vault, mint)));
    const { BN } = await import('@coral-xyz/anchor');
    const stock = await Promise.all(cardKeys.map((mint, index) => program.methods.stock!(index, new BN(GAMES))
      .accountsPartial({ admin: admin.publicKey, vault, mint, store: tokenAccount(vault, mint) }).instruction()));
    await run('house stake', stock);
  }
  const deployed = JSON.parse(readFileSync(FILE, 'utf8')) as { lookup: string };
  const shared = [vault, ...cardKeys, ...cardKeys.map((mint) => tokenAccount(vault, mint)), ...hatKeys, TOKEN_PROGRAM, ATA_PROGRAM, SystemProgram.programId, DELEGATION_PROGRAM, VALIDATOR];
  const address = deployed.lookup || (await lookup(shared));
  const names = (keys: typeof cardKeys) => keys.map((key) => key.toBase58());
  writeFileSync(FILE, `${JSON.stringify({ program: PROGRAM_ID.toBase58(), cards: names(cardKeys), hats: names(hatKeys), lookup: address }, null, 2)}\n`);
  await pause(1000);
  say('Ready.');
}

main().catch((error: unknown) => {
  say(error instanceof Error ? error.message : 'Setup failed');
  process.exitCode = 1;
});
