import { PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY, TransactionInstruction } from '@solana/web3.js';
import { ATA_PROGRAM, TOKEN_PROGRAM } from '../src/chain/config';
import { tokenAccount } from '../src/chain/pdas';

/** The few SPL Token and token-metadata instructions the setup needs, encoded by hand. */
export const MINT_SIZE = 82;
const METADATA_PROGRAM = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s');

const signer = (pubkey: PublicKey, isWritable = false) => ({ pubkey, isSigner: true, isWritable });
const write = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true });
const read = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });

export function initMint(mint: PublicKey, decimals: number, authority: PublicKey): TransactionInstruction {
  const data = Buffer.concat([Buffer.from([20, decimals]), authority.toBuffer(), Buffer.from([0])]);
  return new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: [write(mint)], data });
}

export function giveMint(mint: PublicKey, from: PublicKey, to: PublicKey): TransactionInstruction {
  const data = Buffer.concat([Buffer.from([6, 0, 1]), to.toBuffer()]);
  return new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: [write(mint), signer(from)], data });
}

export function createStore(payer: PublicKey, owner: PublicKey, mint: PublicKey): TransactionInstruction {
  const keys = [signer(payer, true), write(tokenAccount(owner, mint)), read(owner), read(mint), read(SystemProgram.programId), read(TOKEN_PROGRAM)];
  return new TransactionInstruction({ programId: ATA_PROGRAM, keys, data: Buffer.from([1]) });
}

const text = (value: string): Buffer => {
  const bytes = Buffer.from(value);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(bytes.length);
  return Buffer.concat([size, bytes]);
};

/** CreateMetadataAccountV3, so wallets and Explorer show a name instead of an address. */
export function nameToken(mint: PublicKey, authority: PublicKey, name: string, symbol: string, uri: string): TransactionInstruction {
  const [metadata] = PublicKey.findProgramAddressSync([Buffer.from('metadata'), METADATA_PROGRAM.toBuffer(), mint.toBuffer()], METADATA_PROGRAM);
  const none = [0, 0, 0]; // creators, collection, uses
  const data = Buffer.concat([Buffer.from([33]), text(name), text(symbol), text(uri), Buffer.from([0, 0, ...none, 1, 0])]);
  const keys = [write(metadata), read(mint), signer(authority), signer(authority, true), read(authority), read(SystemProgram.programId), read(SYSVAR_RENT_PUBKEY)];
  return new TransactionInstruction({ programId: METADATA_PROGRAM, keys, data });
}
