import { BN, type Idl, Program } from "@coral-xyz/anchor";
import {
  type AccountMeta,
  Connection,
  type PublicKey,
  type TransactionInstruction,
} from "@solana/web3.js";
import idl from "../gen/animal_spirits.json";
import {
  DEPOSITS,
  FEEDS,
  MAGIC_PROGRAM,
  ORACLE_QUEUE,
  PERMISSION_PROGRAM,
  PROGRAM_ID,
  TEE_RPC,
} from "./config";
import {
  barPda,
  handPda,
  permissionPda,
  regularPda,
  sealedPda,
  tablePda,
} from "./pdas";
import type { Ticket } from "./ticket";

/** Only builds instructions and reads accounts we already have. It never uses its connection. */
export function openProgram(): Program {
  return new Program({ ...idl, address: PROGRAM_ID.toBase58() } as Idl, {
    connection: new Connection(TEE_RPC),
  });
}

const write = (pubkey: PublicKey): AccountMeta => ({
  pubkey,
  isSigner: false,
  isWritable: true,
});
const read = (pubkey: PublicKey): AccountMeta => ({
  pubkey,
  isSigner: false,
  isWritable: false,
});
/** What it takes to open or close an account that lives only on the rollup. */
const deposits = () => ({
  bar: barPda(),
  ephemeralVault: DEPOSITS,
  permissionProgram: PERMISSION_PROGRAM,
  magicProgram: MAGIC_PROGRAM,
});

/** Every instruction is built with explicit accounts, so nothing is looked up over the network. */
export class Moves {
  constructor(private readonly program: Program) {}

  private build(
    name: string,
    args: unknown[],
    accounts: Record<string, PublicKey>,
    rest: AccountMeta[] = [],
  ): Promise<TransactionInstruction> {
    const method = this.program.methods[name];
    if (!method) throw new Error(`The program has no ${name}`);
    return method(...args)
      .accountsPartial(accounts)
      .remainingAccounts(rest)
      .instruction();
  }

  /** Nobody else is there yet. House animals play until a friend takes over one of them. */
  async openTable(
    player: PublicKey,
    nonce: bigint,
    animals: number[],
    salt: Uint8Array,
    code: Uint8Array,
  ): Promise<TransactionInstruction[]> {
    const table = tablePda(player, nonce);
    const [sealed, hand] = [sealedPda(table), handPda(table, 0)];
    const open = this.build(
      "openTable",
      [new BN(nonce.toString()), animals, Array.from(salt), Array.from(code)],
      {
        player,
        table,
        sealed,
        hand,
        ...deposits(),
        tablePermission: permissionPda(table),
        sealedPermission: permissionPda(sealed),
        handPermission: permissionPda(hand),
      },
    );
    return Promise.all([open, this.keepTidy(player, table, [0])]);
  }

  /** `people` are the real seats with somebody in them, here and below. */
  join(
    player: PublicKey,
    { key: table, code }: Ticket,
    seat: number,
    salt: Uint8Array,
    people: number[],
  ): Promise<TransactionInstruction[]> {
    const hand = handPda(table, seat);
    const join = this.build(
      "join",
      [seat, Array.from(salt), Array.from(code)],
      {
        player,
        table,
        sealed: sealedPda(table),
        hand,
        handPermission: permissionPda(hand),
        ...deposits(),
      },
    );
    return Promise.all([
      join,
      this.keepTidy(player, table, [...new Set([...people, seat])]),
    ]);
  }

  deal(
    player: PublicKey,
    table: PublicKey,
    people: number[],
  ): Promise<TransactionInstruction[]> {
    const accounts = {
      player,
      table,
      sealed: sealedPda(table),
      oracleQueue: ORACLE_QUEUE,
      magicProgram: MAGIC_PROGRAM,
    };
    return Promise.all([
      this.build("deal", [], accounts, clockwork(table, people)),
      this.keepTidy(player, table, people),
    ]);
  }

  /** Has the crank clear the table away once nobody needs it. */
  private async keepTidy(
    player: PublicKey,
    table: PublicKey,
    people: number[],
  ): Promise<TransactionInstruction> {
    return this.build(
      "keepTidy",
      [],
      { player, table, magicProgram: MAGIC_PROGRAM },
      (await this.clear(table, people)).keys,
    );
  }

  clear(table: PublicKey, people: number[]): Promise<TransactionInstruction> {
    const sealed = sealedPda(table);
    const hands = [...people]
      .sort((a, b) => a - b)
      .map((seat) => handPda(table, seat))
      .flatMap((hand) => [write(hand), write(permissionPda(hand))]);
    return this.build(
      "clear",
      [],
      {
        table,
        sealed,
        ...deposits(),
        tablePermission: permissionPda(table),
        sealedPermission: permissionPda(sealed),
      },
      hands,
    );
  }

  play(
    player: PublicKey,
    table: PublicKey,
    seat: number,
    mask: number,
  ): Promise<TransactionInstruction> {
    return this.build("play", [mask], {
      player,
      table,
      sealed: sealedPda(table),
      hand: handPda(table, seat),
    });
  }

  call(
    player: PublicKey,
    table: PublicKey,
    seat: number,
  ): Promise<TransactionInstruction> {
    return this.build("call", [], {
      player,
      table,
      sealed: sealedPda(table),
      hand: handPda(table, seat),
    });
  }

  back(
    player: PublicKey,
    table: PublicKey,
    seat: number,
  ): Promise<TransactionInstruction> {
    return this.build("back", [], {
      player,
      table,
      sealed: sealedPda(table),
      hand: handPda(table, seat),
    });
  }

  tick(table: PublicKey, people: number[]): Promise<TransactionInstruction> {
    return this.build(
      "tick",
      [],
      { table, sealed: sealedPda(table) },
      clockwork(table, people),
    );
  }

  collect(
    player: PublicKey,
    table: PublicKey,
  ): Promise<TransactionInstruction> {
    return this.build("collect", [], {
      player,
      table,
      regular: regularPda(player),
      ...deposits(),
    });
  }
}

/** What the clock needs: the prices, and everyone's hand to write to. */
const clockwork = (table: PublicKey, people: number[]): AccountMeta[] => [
  ...FEEDS.map(read),
  ...people.map((seat) => write(handPda(table, seat))),
];
