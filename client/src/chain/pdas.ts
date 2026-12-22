import { PublicKey } from '@solana/web3.js';
import { ATA_PROGRAM, DELEGATION_PROGRAM, PERMISSION_PROGRAM, PROGRAM_ID, TOKEN_PROGRAM } from './config';

function pda(seeds: (string | Uint8Array)[], program = PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync(seeds.map((seed) => Buffer.from(seed as string)), program)[0];
}

export function nonceBytes(nonce: bigint): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, nonce, true);
  return bytes;
}

export const vaultPda = (): PublicKey => pda(['vault']);
export const tablePda = (host: PublicKey, nonce: bigint): PublicKey => pda(['table', host.toBytes(), nonceBytes(nonce)]);
export const handPda = (table: PublicKey): PublicKey => pda(['hand', table.toBytes()]);
export const sealedPda = (table: PublicKey): PublicKey => pda(['sealed', table.toBytes()]);
export const permissionPda = (account: PublicKey): PublicKey => pda(['permission:', account.toBytes()], PERMISSION_PROGRAM);
export const tokenAccount = (owner: PublicKey, mint: PublicKey): PublicKey =>
  pda([owner.toBytes(), TOKEN_PROGRAM.toBytes(), mint.toBytes()], ATA_PROGRAM);

export function delegationPdas(account: PublicKey): { buffer: PublicKey; record: PublicKey; metadata: PublicKey } {
  return {
    buffer: pda(['buffer', account.toBytes()]),
    record: pda(['delegation', account.toBytes()], DELEGATION_PROGRAM),
    metadata: pda(['delegation-metadata', account.toBytes()], DELEGATION_PROGRAM),
  };
}
