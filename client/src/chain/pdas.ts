import { PublicKey } from '@solana/web3.js';
import { DELEGATION_PROGRAM, PERMISSION_PROGRAM, PROGRAM_ID } from './config';

function pda(seeds: (string | Uint8Array)[], program = PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync(seeds.map((seed) => Buffer.from(seed as string)), program)[0];
}

function nonceBytes(nonce: bigint): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, nonce, true);
  return bytes;
}

export const barPda = (): PublicKey => pda(['bar']);
export const tablePda = (host: PublicKey, nonce: bigint): PublicKey => pda(['table', host.toBytes(), nonceBytes(nonce)]);
export const handPda = (table: PublicKey, seat: number): PublicKey => pda(['hand', table.toBytes(), Uint8Array.of(seat)]);
export const sealedPda = (table: PublicKey): PublicKey => pda(['sealed', table.toBytes()]);
export const regularPda = (owner: PublicKey): PublicKey => pda(['regular', owner.toBytes()]);
export const permissionPda = (account: PublicKey): PublicKey => pda(['permission:', account.toBytes()], PERMISSION_PROGRAM);

/** `owner` is the program whose account is lent. */
export function delegationPdas(account: PublicKey, owner = PROGRAM_ID): { buffer: PublicKey; record: PublicKey; metadata: PublicKey } {
  return {
    buffer: pda(['buffer', account.toBytes()], owner),
    record: pda(['delegation', account.toBytes()], DELEGATION_PROGRAM),
    metadata: pda(['delegation-metadata', account.toBytes()], DELEGATION_PROGRAM),
  };
}
