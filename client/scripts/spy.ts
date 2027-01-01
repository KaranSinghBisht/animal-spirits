/**
 * Tries to cheat. Sits down, then asks the private rollup for everything a cheat would want,
 * once as the player and once as a stranger. Fails if any secret comes back.
 *   npm run spy
 */
import { type Connection, Keypair, type PublicKey } from '@solana/web3.js';
import { Game } from '../src/chain/game';
import { ORACLE_QUEUE, PROGRAM_ID } from '../src/chain/config';
import { handPda, sealedPda } from '../src/chain/pdas';
import { openRollup } from '../src/chain/rollup';
import { Refused } from '../src/chain/sturdy';
import { newCode } from '../src/chain/ticket';
import { pause, pretendStorage, run, say } from './node';

pretendStorage();

const BLOCKS = 40;
const BLOCK_MS = 15_000;
/** Forty bytes or more, written in base58. */
const LONG = 54;
let leaks = 0;
const verdict = (label: string, leaked: boolean, detail = ''): void => {
  if (leaked) leaks += 1;
  say(`${leaked ? 'LEAK  ' : 'sealed'} ${label}${detail ? `: ${detail}` : ''}`);
};

/** Reads every transaction that touched an account, as this visitor is allowed to see them. */
async function readHistory(who: string, connection: Connection, account: PublicKey, label: string): Promise<void> {
  const list = await connection.getSignaturesForAddress(account, { limit: 40 }).catch((error: Error) => { say(`       ${who}: history of ${label}: ${error.message.slice(0, 90)}`); return []; });
  say(`       ${who}: ${list.length} signatures listed for ${label}`);
  for (const { signature } of list) {
    const tx = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }).catch(() => null);
    if (!tx) continue;
    if (process.env.RAW) say(JSON.stringify(tx).slice(0, 700));
    const logs = tx.meta?.logMessages ?? [];
    const name = logs.map((line) => /Instruction: (\w+)/.exec(line)?.[1]).filter(Boolean).join('+') || 'a blanked transaction';
    const data = tx.transaction.message.compiledInstructions.map((ix) => ix.data.length);
    const inner = (tx.meta?.innerInstructions ?? []).flatMap((set) => set.instructions.map((ix) => ix.data.length));
    const ours = tx.transaction.message.staticAccountKeys.some((key) => key.equals(PROGRAM_ID)) && data.some((size) => size > 0);
    say(`       ${who}: can open ${name} (data ${data.join(',')} | inner ${inner.join(',')})`);
    if (ours) verdict(`${who} reads one of our transactions`, true, signature);
  }
}

type Block = { result?: { transactions?: { transaction: { message: { instructions: { data: string }[] } } }[] } };
/** Asks once, without our usual retries: a refusal is an answer here. */
async function blockAt(connection: Connection, slot: number): Promise<Block | 'refused' | 'no answer'> {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBlock', params: [slot, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }] });
  const answer = await fetch(connection.rpcEndpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(BLOCK_MS) }).catch(() => null);
  if (answer?.status === 401 || answer?.status === 403) return 'refused';
  return answer?.ok ? ((await answer.json().catch(() => 'no answer')) as Block | 'no answer') : 'no answer';
}

/** Looks for the randomness anywhere else: the oracle's queue, whole blocks, and the queue's live logs. */
async function lookAround(who: string, connection: Connection, slot: number, heard: string[]): Promise<void> {
  await readHistory(who, connection, ORACLE_QUEUE, 'the randomness queue');
  const blocks = await Promise.all(Array.from({ length: BLOCKS }, (_, at) => blockAt(connection, slot + at)));
  const count = (what: string): number => blocks.filter((block) => block === what).length;
  const opened = blocks.flatMap((block) => (typeof block === 'object' && block.result ? [block.result] : []));
  const readable = opened.flatMap(({ transactions }) => transactions ?? []).filter((tx) => tx.transaction.message.instructions.some(({ data }) => data.length >= LONG)).length;
  say(`       ${who}: asked for ${BLOCKS} blocks, ${count('refused')} refused, ${opened.length} opened, ${count('no answer')} no answer; ${readable} readable long instructions`);
  if (count('no answer') > BLOCKS / 2) throw new Error('Most blocks gave no answer, so this proves nothing. Try again.');
  verdict(`${who} finds instruction data in blocks`, readable > 0);
  verdict(`${who} overhears the shuffle in the log stream`, heard.some((line) => /Shuffled|randomness/i.test(line)), `${heard.length} log lines heard`);
}

/** A stranger can find any table on the rollup. Without the link's code, they must not be able to sit down at it. */
async function gatecrash(key: PublicKey): Promise<void> {
  const refusal = await new Game(Keypair.generate()).join({ key, code: newCode() }, 1).then(() => '', (error: unknown) => (error instanceof Refused ? error.code : String(error)));
  if (refusal && refusal !== 'WrongCode') throw new Error(`Expected to be refused for the code, but: ${refusal}`);
  verdict('stranger sits down without the code', !refusal);
}

run(async () => {
  const [game, friend] = [new Game(Keypair.generate()), new Game(Keypair.generate())];
  const visitors: [string, Connection][] = [['player', await game.signIn()], ['friend', await friend.signIn()], ['stranger', await openRollup(Keypair.generate())]];
  const heard = new Map<string, string[]>(visitors.map(([who]) => [who, []]));
  for (const [who, connection] of visitors) connection.onLogs(ORACLE_QUEUE, (logs) => heard.get(who)?.push(...logs.logs), 'confirmed');
  const ticket = await game.open([3, 2, 0, 1]);
  const table = ticket.key;
  await gatecrash(table);
  await friend.join(ticket, 2);
  const slot = await (await game.signIn()).getSlot('confirmed');
  await game.deal();
  await pause(3500);
  await Promise.all(visitors.map(async ([who, connection]) => {
    const reads = async (account: PublicKey): Promise<boolean> => Boolean((await connection.getAccountInfo(account).catch(() => null))?.data.length);
    verdict(`${who} reads the sealed account`, await reads(sealedPda(table)));
    for (const [owner, seat] of [['player', 0], ['friend', 2]] as const) {
      const seen = await reads(handPda(table, seat));
      if (who === owner) say(`       ${who} reads their own hand: ${seen ? 'yes' : 'NO'}`);
      else verdict(`${who} reads the ${owner}’s hand`, seen);
    }
    say(`       ${who} reads the public table: ${(await reads(table)) ? 'yes' : 'NO'}`);
    await readHistory(who, connection, table, 'the table');
    await readHistory(who, connection, sealedPda(table), 'the sealed account');
    await lookAround(who, connection, slot, heard.get(who) ?? []);
  }));
  if (leaks) throw new Error(`${leaks} leak(s)`);
  say('Nothing leaked.');
});
