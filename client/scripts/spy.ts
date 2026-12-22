/**
 * Tries to cheat. Sits down, then asks the private rollup for everything a cheat would want,
 * once as the player and once as a stranger. Fails if any secret comes back.
 *   ADMIN_KEY=... npm run spy
 */
import { type Connection, Keypair, type PublicKey } from '@solana/web3.js';
import { Game } from '../src/chain/game';
import { ORACLE_QUEUE, PROGRAM_ID } from '../src/chain/config';
import { handPda, sealedPda } from '../src/chain/pdas';
import { openRollup } from '../src/chain/rollup';
import { keepKey, pause, say } from './node';

const memory = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) } });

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

/** Looks for the randomness anywhere else: the oracle's queue, whole blocks, and the queue's live logs. */
async function lookAround(who: string, connection: Connection, slot: number, heard: string[]): Promise<void> {
  await readHistory(who, connection, ORACLE_QUEUE, 'the randomness queue');
  let [opened, readable] = [0, 0];
  for (let at = slot; at < slot + 40; at += 1) {
    const block = await connection.getBlock(at, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }).catch(() => null);
    if (!block) continue;
    opened += 1;
    readable += block.transactions.filter((tx) => tx.transaction.message.compiledInstructions.some((ix) => ix.data.length >= 40)).length;
  }
  say(`       ${who}: ${opened} of 40 blocks opened, ${readable} readable long instructions in them`);
  verdict(`${who} finds instruction data in blocks`, readable > 0);
  verdict(`${who} overhears the shuffle in the log stream`, heard.some((line) => /Shuffled|randomness/i.test(line)), `${heard.length} log lines heard`);
}

async function main(): Promise<void> {
  const player = keepKey('player-1');
  const game = new Game(player);
  await game.signIn();
  const visitors: [string, Connection][] = [['player', await game.signIn()], ['stranger', await openRollup(Keypair.generate())]];
  const heard = new Map<string, string[]>(visitors.map(([who]) => [who, []]));
  for (const [who, connection] of visitors) connection.onLogs(ORACLE_QUEUE, (logs) => heard.get(who)?.push(...logs.logs), 'confirmed');
  const table = await game.sitDown([3, 2, 0, 1]);
  const slot = await (await game.signIn()).getSlot('confirmed');
  await game.start();
  await pause(3500);
  for (const [who, connection] of visitors) {
    verdict(`${who} reads the sealed account`, (await connection.getAccountInfo(sealedPda(table))) !== null);
    const hand = await connection.getAccountInfo(handPda(table));
    if (who === 'stranger') verdict('stranger reads the player’s hand', hand !== null);
    else say(`       player reads their own hand: ${hand ? 'yes' : 'NO'}`);
    say(`       ${who} reads the public table: ${(await connection.getAccountInfo(table).catch(() => null)) ? 'yes' : 'NO'}`);
    await readHistory(who, connection, table, 'the table');
    await readHistory(who, connection, sealedPda(table), 'the sealed account');
    await lookAround(who, connection, slot, heard.get(who) ?? []);
  }
  say(leaks ? `${leaks} leak(s)` : 'Nothing leaked.');
  process.exit(leaks ? 1 : 0);
}


main().catch((error: unknown) => { say(error instanceof Error ? error.message : 'failed'); process.exit(1); });
