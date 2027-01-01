import { utils } from '@coral-xyz/anchor';
import { ComputeBudgetProgram, type Connection, type Keypair, type TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import idl from '../gen/animal_spirits.json';
import { Refused, Told } from './sturdy';
import { useTxLog } from './txlog';

const TIMEOUT_MS = 40_000;
const POLL_MS = 40;
const UNITS = 1_000_000;

export interface Outgoing {
  connection: Connection;
  signer: Keypair;
  instructions: TransactionInstruction[];
  name: string;
}

/** Signs in the page, sends, waits for confirmation, and records the real time it took. */
export async function send({ connection, signer, instructions, name }: Outgoing): Promise<string> {
  const { blockhash } = await connection.getLatestBlockhash('confirmed');
  const budget = ComputeBudgetProgram.setComputeUnitLimit({ units: UNITS });
  const message = new TransactionMessage({ payerKey: signer.publicKey, recentBlockhash: blockhash, instructions: [budget, ...instructions] }).compileToV0Message();
  const tx = new VersionedTransaction(message);
  tx.sign([signer]);
  const signature = utils.bytes.bs58.encode(Buffer.from(tx.signatures[0] ?? []));
  const started = performance.now();
  const row = useTxLog.getState().add({ name, signature, ms: null, status: 'sent' });
  const took = () => Math.round(performance.now() - started);
  try {
    await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
    await confirm(connection, signature);
    useTxLog.getState().settle(row, 'done', took());
    return signature;
  } catch (error) {
    useTxLog.getState().settle(row, 'failed', took());
    throw error;
  }
}

async function confirm(connection: Connection, signature: string): Promise<void> {
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    // A busy server only means we don't know yet. The transaction may well have landed, so keep asking.
    const { value } = await connection.getSignatureStatuses([signature]).catch(() => ({ value: [null] }));
    const status = value[0];
    if (status?.err) throw refusal(status.err);
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return;
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
  throw new Told('No answer from the network yet. Try again.');
}

/** The program's own reason if it refused, otherwise a plain line. */
function refusal(error: unknown): Refused {
  const custom = (error as { InstructionError?: [number, { Custom?: number }] }).InstructionError?.[1]?.Custom;
  const known = idl.errors.find(({ code }) => code === custom);
  return known ? new Refused(known.name, `${known.msg}.`) : new Refused('Unknown', 'The network refused that.');
}
