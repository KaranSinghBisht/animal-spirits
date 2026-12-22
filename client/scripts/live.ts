/**
 * Gate A: plays whole games on devnet with the page's own chain code and a throwaway key.
 *   ADMIN_KEY=... npm run live            one game
 *   ADMIN_KEY=... GAMES=3 npm run live    several
 */
import { Keypair, LAMPORTS_PER_SOL, SystemProgram } from '@solana/web3.js';
import { sealedPda } from '../src/chain/pdas';
import { Game } from '../src/chain/game';
import { send } from '../src/chain/send';
import { EVENT, type HandState, NONE, PHASE, type TableEvent, type TableState } from '../src/chain/state';
import { useTxLog } from '../src/chain/txlog';
import { fatalCall, handOf, matches, seedOf } from '../src/chain/verify';
import { adminKey, keepKey, pause, say } from './node';
import { choose } from './player';

const NAMES = ['bear', 'bull', 'swan', 'crab'];
const ASSETS = ['SOL', 'BTC', 'ETH', 'GOLD', 'CASH'];
const FUND = 0.08 * LAMPORTS_PER_SOL;
const LIMIT_MS = 9 * 60_000;

const memory = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) } });

const started = Date.now();
const clock = (): string => `${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s`;

async function fund(game: Game): Promise<void> {
  if ((await game.base.getBalance(game.host)) >= FUND / 2) return;
  const admin = adminKey();
  const move = SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: game.host, lamports: FUND });
  await send({ connection: game.base, signer: admin, instructions: [move], name: 'fund', layer: 'solana' });
}

function tell(event: TableEvent, table: TableState): string {
  const who = (seat: number) => (seat === 0 ? 'YOU' : NAMES[table.animals[seat] ?? 0] ?? '?');
  const lines: Record<number, () => string> = {
    [EVENT.deal]: () => `round ${event.b}: the table calls ${ASSETS[event.a]} (moves ${table.moves.join(' ')} ppm)`,
    [EVENT.play]: () => `${who(event.seat)} plays ${event.a}${event.c ? ' *tell*' : ''}`,
    [EVENT.call]: () => `${who(event.seat)} calls ${who(event.a)} a liar`,
    [EVENT.flip]: () => `flipped: ${[event.a, event.b].filter((card) => card !== NONE).map((card) => ASSETS[card]).join(' ')} -> ${event.c ? 'LIE' : 'honest'}`,
    [EVENT.ring]: () => `phone rings for ${who(event.seat)}, one in ${event.a}`,
    [EVENT.answer]: () => `${who(event.seat)}: ${event.a ? 'THE FLOOR OPENS' : 'wrong number'}`,
    [EVENT.win]: () => `${who(event.seat)} WINS`,
  };
  return lines[event.kind]?.() ?? 'unknown event';
}

async function playOne(game: Game): Promise<TableState> {
  const dealt: { round: number; cards: number[] }[] = [];
  let [seen, busy, calls, alone] = [0, false, 0, 0];
  let hand: HandState | null = null;
  let resolve: (state: TableState) => void = () => undefined;
  const over = new Promise<TableState>((done) => (resolve = done));
  const act = async (table: TableState): Promise<void> => {
    if (busy || !hand || hand.round !== table.round || table.phase !== PHASE.turn || table.turn !== 0 || !table.alive[0]) return;
    busy = true;
    const choice = choose(table, hand);
    await (choice === 'call' ? game.call() : game.play(choice)).catch((error: Error) => say(`${clock()} refused: ${error.message}`));
    busy = false;
  };
  game.watch({
    hand: (next) => {
      hand = next;
      if (!dealt.some((entry) => entry.round === next.round) && next.cards[0] !== NONE) dealt.push({ round: next.round, cards: next.cards });
      if (game.state) void act(game.state);
    },
    table: (table) => {
      for (const event of table.events) if (event.no >= seen) say(`${clock()} ${tell(event, table)}`);
      const fresh = table.events.filter((event) => event.no >= seen).sort((a, b) => a.no - b.no);
      calls += fresh.filter((event) => event.kind === EVENT.call).length;
      if (fresh.at(-1)?.kind === EVENT.call && table.phase === PHASE.called) alone += 1;
      seen = Math.max(seen, ...table.events.map((event) => event.no + 1));
      if (table.phase === PHASE.over) resolve(table);
      else void act(table);
    },
  });
  const table = await Promise.race([over, pause(LIMIT_MS).then(() => Promise.reject(new Error('The game did not finish')))]);
  game.unwatch();
  check(table, dealt);
  say(`${clock()} ${alone} of ${calls} calls were seen as final before any card turned over`);
  if (alone === 0) throw new Error('A call and its answer arrived together');
  return table;
}

function check(table: TableState, dealt: { round: number; cards: number[] }[]): void {
  if (!matches(table.vrf, table.salt, table.commitment)) throw new Error('The revealed seed does not match the commitment');
  const seed = seedOf(table.vrf, table.salt);
  for (const { round, cards } of dealt) {
    if (handOf(seed, round, 0).join() !== cards.join()) throw new Error(`Round ${round} was not dealt from the seed`);
  }
  for (let seat = 0; seat < 4; seat += 1) {
    const survived = table.alive[seat];
    if (survived !== (table.calls[seat] ?? 0) < fatalCall(seed, seat)) throw new Error('A phone call does not match the seed');
  }
  say(`${clock()} deal checked: ${dealt.length} hands and every phone call match the seed`);
}

async function main(): Promise<void> {
  const fresh = process.env.FRESH === '1';
  const game = new Game(fresh ? Keypair.generate() : keepKey(`player-${process.env.PLAYER ?? '1'}`));
  await fund(game);
  for (let round = 0; round < Number(process.env.GAMES ?? 1); round += 1) {
    const before = await game.holdings();
    const signIn = game.signIn();
    say(`${clock()} sitting down`);
    const table = await game.sitDown([3, 2, 0, 1]);
    say(`${clock()} seated at ${table.toBase58()}`);
    await signIn;
    await game.start();
    say(`${clock()} started; my view of the sealed account: ${JSON.stringify(await game.peek(sealedPda(table)))}`);
    const result = await playOne(game);
    await game.cashOut();
    const after = await game.holdings();
    say(`${clock()} settled. ${result.winner === 0 ? 'Won' : 'Lost'}. Cards ${before.cards.join(' ')} -> ${after.cards.join(' ')}. Hats ${after.hats.join(' ')}`);
  }
  for (const row of [...useTxLog.getState().rows].reverse()) say(`  ${row.layer.padEnd(7)} ${row.name.padEnd(12)} ${String(row.ms).padStart(6)} ms  ${row.status}`);
  process.exit(0);
}

main().catch((error: unknown) => {
  say(`${clock()} FAILED: ${error instanceof Error ? error.message : 'unknown'}`);
  for (const row of [...useTxLog.getState().rows].reverse()) say(`  ${row.layer} ${row.name} ${row.ms} ms ${row.status} ${row.layer === 'solana' ? row.signature : ''}`);
  process.exit(1);
});
