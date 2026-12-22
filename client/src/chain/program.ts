import { BN, type Idl, Program } from '@coral-xyz/anchor';
import { type AccountMeta, type Connection, PublicKey, type TransactionInstruction } from '@solana/web3.js';
import idl from '../gen/animal_spirits.json';
import { CARD_MINTS, FEEDS, HAT_MINTS, ORACLE_QUEUE, VALIDATOR } from './config';
import { delegationPdas, handPda, permissionPda, sealedPda, tablePda, tokenAccount, vaultPda } from './pdas';

export function openProgram(connection: Connection): Program {
  return new Program({ ...idl, address: idl.address } as Idl, { connection });
}

const write = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: true });
const read = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: false });

export function secrets(table: PublicKey): { table: PublicKey; hand: PublicKey; sealed: PublicKey } {
  return { table, hand: handPda(table), sealed: sealedPda(table) };
}

/** Every instruction is built with explicit accounts, so nothing is looked up over the network. */
export class Moves {
  constructor(private readonly program: Program) {}

  private build(name: string, args: unknown[], accounts: Record<string, PublicKey>, rest: AccountMeta[] = []): Promise<TransactionInstruction> {
    const method = this.program.methods[name];
    if (!method) throw new Error(`The program has no ${name}`);
    return method(...args).accountsPartial(accounts).remainingAccounts(rest).instruction();
  }

  starter(host: PublicKey): Promise<TransactionInstruction> {
    const rest = [...CARD_MINTS.map(write), ...CARD_MINTS.map((mint) => write(tokenAccount(host, mint)))];
    return this.build('starter', [], { host, vault: vaultPda() }, rest);
  }

  sit(host: PublicKey, player: PublicKey, nonce: bigint, animals: number[]): Promise<TransactionInstruction> {
    const vault = vaultPda();
    const rest = [host, vault].flatMap((owner) => CARD_MINTS.map((mint) => write(tokenAccount(owner, mint))));
    const args = [new BN(nonce.toString()), animals, player];
    return this.build('sit', args, { host, vault, ...secrets(tablePda(host, nonce)) }, rest);
  }

  handOver(host: PublicKey, nonce: bigint): Promise<TransactionInstruction> {
    const accounts: Record<string, PublicKey> = { host, validator: VALIDATOR };
    for (const [name, account] of Object.entries(secrets(tablePda(host, nonce)))) {
      const { buffer, record, metadata } = delegationPdas(account);
      const label = name.charAt(0).toUpperCase() + name.slice(1);
      Object.assign(accounts, {
        [name]: account, [`buffer${label}`]: buffer, [`delegationRecord${label}`]: record, [`delegationMetadata${label}`]: metadata,
      });
    }
    return this.build('handOver', [new BN(nonce.toString())], accounts);
  }

  start(player: PublicKey, table: PublicKey, salt: Uint8Array): Promise<TransactionInstruction> {
    const accounts = secrets(table);
    return this.build('start', [Array.from(salt)], {
      player, ...accounts, oracleQueue: ORACLE_QUEUE,
      tablePermission: permissionPda(accounts.table),
      handPermission: permissionPda(accounts.hand),
      sealedPermission: permissionPda(accounts.sealed),
    }, FEEDS.map(read));
  }

  play(player: PublicKey, table: PublicKey, mask: number): Promise<TransactionInstruction> {
    return this.build('play', [mask], { player, ...secrets(table) });
  }

  call(player: PublicKey, table: PublicKey): Promise<TransactionInstruction> {
    return this.build('call', [], { player, ...secrets(table) });
  }

  tick(table: PublicKey): Promise<TransactionInstruction> {
    return this.build('tick', [], secrets(table), FEEDS.map(read));
  }

  closeTable(payer: PublicKey, table: PublicKey): Promise<TransactionInstruction> {
    return this.build('closeTable', [], { payer, ...secrets(table) });
  }

  settle(payer: PublicKey, host: PublicKey, table: PublicKey): Promise<TransactionInstruction> {
    const vault = vaultPda();
    const rest = [
      ...[vault, host].flatMap((owner) => CARD_MINTS.map((mint) => write(tokenAccount(owner, mint)))),
      ...HAT_MINTS.map(write),
      ...HAT_MINTS.map((mint) => write(tokenAccount(host, mint))),
    ];
    return this.build('settle', [], { payer, host, vault, ...secrets(table) }, rest);
  }
}
