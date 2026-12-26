import { utils } from '@coral-xyz/anchor';
import {
  type AddressLookupTableAccount, ComputeBudgetProgram, type Connection, type Keypair, type TransactionInstruction,
  TransactionMessage, VersionedTransaction,
} from '@solana/web3.js';
import { Told } from './sturdy';
import { useTxLog } from './txlog';

/** On Solana a transaction can still land for about a minute. Giving up sooner could mean paying twice. */
const TIMEOUT_MS = { solana: 75_000, rollup: 40_000 };
const POLL_MS = { solana: 600, rollup: 40 };

export interface Outgoing {
  connection: Connection;
  signer: Keypair;
  instructions: TransactionInstruction[];
  name: string;
  layer: 'solana' | 'rollup';
  units?: number;
  lookup?: AddressLookupTableAccount[];
  /** Other keys that must sign, such as a new token's own address. */
  extra?: Keypair[];
}

/** Signs in the page, sends, waits for confirmation, and records the real time it took. */
export async function send(out: Outgoing): Promise<string> {
  const { connection, signer, layer } = out;
  const latest = await connection.getLatestBlockhash('confirmed');
  const budget = ComputeBudgetProgram.setComputeUnitLimit({ units: out.units ?? 1_000_000 });
  const message = new TransactionMessage({
    payerKey: signer.publicKey, recentBlockhash: latest.blockhash, instructions: [budget, ...out.instructions],
  }).compileToV0Message(out.lookup);
  const tx = new VersionedTransaction(message);
  tx.sign([signer, ...(out.extra ?? [])]);
  const signature = utils.bytes.bs58.encode(Buffer.from(tx.signatures[0] ?? []));
  const started = performance.now();
  const row = useTxLog.getState().add({ name: out.name, layer, signature, ms: null, status: 'sent' });
  const took = () => Math.round(performance.now() - started);
  try {
    await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
    await confirm(connection, signature, layer);
    useTxLog.getState().settle(row, 'done', took());
    return signature;
  } catch (error) {
    useTxLog.getState().settle(row, 'failed', took());
    throw error;
  }
}

async function confirm(connection: Connection, signature: string, layer: 'solana' | 'rollup'): Promise<void> {
  const deadline = Date.now() + TIMEOUT_MS[layer];
  while (Date.now() < deadline) {
    // A busy server only means we don't know yet. The transaction may well have landed, so keep asking.
    const { value } = await connection.getSignatureStatuses([signature]).catch(() => ({ value: [null] }));
    const status = value[0];
    if (status?.err) throw new Told(await reason(connection, signature));
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return;
    await new Promise((done) => setTimeout(done, POLL_MS[layer]));
  }
  throw new Told('No answer from the network yet. Try again.');
}

/** The program's own message if it refused, otherwise a plain line. */
async function reason(connection: Connection, signature: string): Promise<string> {
  const tx = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }).catch(() => null);
  for (const line of tx?.meta?.logMessages ?? []) {
    const said = /Error Message: (.+?)\.*$/.exec(line);
    if (said) return `${said[1]}.`;
  }
  return 'The network refused that.';
}
