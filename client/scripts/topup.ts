import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import { DELEGATION_PROGRAM } from '../src/chain/config';
import { delegationPdas } from '../src/chain/pdas';

/** MagicBlock's own program for moving SOL and tokens into the rollup. */
const ROLLUP_BANK = new PublicKey('SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2');
const TRANSFER = 20;
const SALT_SIZE = 32;

/**
 * Adds SOL to an account that is already lent to the rollup, by way of Solana. MagicBlock's program puts it in an account of its own,
 * used once, and lends that, so the salt must be new every time. The same bytes as `lamportsDelegatedTransferIx` in MagicBlock's SDK.
 */
export function topUp(payer: PublicKey, to: PublicKey, lamports: number, salt = crypto.getRandomValues(new Uint8Array(SALT_SIZE))): TransactionInstruction {
  const find = (...seeds: Uint8Array[]): PublicKey => PublicKey.findProgramAddressSync(seeds, ROLLUP_BANK)[0];
  const parcel = find(Buffer.from('lamports'), payer.toBytes(), to.toBytes(), salt);
  const lent = delegationPdas(parcel, ROLLUP_BANK);
  const data = Buffer.alloc(1 + 8 + SALT_SIZE);
  data.writeUInt8(TRANSFER, 0);
  data.writeBigUInt64LE(BigInt(lamports), 1);
  data.set(salt, 9);
  const write = (pubkey: PublicKey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
  const read = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
  return new TransactionInstruction({
    programId: ROLLUP_BANK,
    data,
    keys: [
      write(payer, true), write(find(Buffer.from('rent'))), write(parcel), read(ROLLUP_BANK),
      write(lent.buffer), write(lent.record), write(lent.metadata), read(DELEGATION_PROGRAM), read(SystemProgram.programId),
      write(to), read(delegationPdas(to).record),
    ],
  });
}
