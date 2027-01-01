/**
 * Whole games between friends, each with a brand-new key that has never held any SOL.
 *   npm run friends                      two people and two house animals
 *   PEOPLE=4 TABLES=3 npm run friends    three tables of four, at once
 *   PEOPLE=1 npm run friends             alone against the house
 * It exits 1 if a game doesn't finish, a deal doesn't check out, or anyone can read somebody else's cards.
 */
import { Keypair } from '@solana/web3.js';
import { Game } from '../src/chain/game';
import { handPda, sealedPda } from '../src/chain/pdas';
import { EVENT, PHASE, type TableState } from '../src/chain/state';
import { useTxLog } from '../src/chain/txlog';
import { Witness } from '../src/chain/witness';
import { clock, pause, pretendStorage, run, say } from './node';
import { type Played, playOut } from './player';

const PEOPLE = Number(process.env.PEOPLE ?? 2);
const TABLES = Number(process.env.TABLES ?? 1);
const LIMIT_MS = 14 * 60_000;
const NAMES = ['bear', 'bull', 'swan', 'crab'];
pretendStorage();

function tell(table: TableState, from: number): number {
  for (const event of table.events.filter(({ no }) => no >= from)) {
    const who = (seat: number): string => `${NAMES[table.animals[seat] ?? 0]}${table.people[seat] ? '*' : ''}`;
    const line = { [EVENT.deal]: `round ${event.b}`, [EVENT.call]: `${who(event.seat)} calls ${who(event.a)}`, [EVENT.answer]: `${who(event.seat)} ${event.a ? 'is out' : 'stays'}`, [EVENT.win]: `${who(event.seat)} wins` }[event.kind];
    if (line && TABLES === 1) say(`${clock()} ${line}`);
  }
  return Math.max(from, ...table.events.map(({ no }) => no + 1));
}

/** Everyone asks for every hand and the sealed cards. Each person may see one hand: their own. */
async function snoop(games: Game[]): Promise<void> {
  const table = games[0]?.table;
  if (!table) return;
  const stranger = new Game(Keypair.generate());
  for (const [who, game] of [...games, stranger].entries()) {
    const seen = await Promise.all(games.map((_, seat) => game.peek(handPda(table, seat))));
    seen.forEach((info, seat) => {
      if (Boolean(info?.data.length) !== (who === seat)) throw new Error(`Person ${who} ${info ? 'can' : 'cannot'} read hand ${seat}`);
    });
    if (await game.peek(sealedPda(table))) throw new Error(`Person ${who} can read the sealed cards`);
  }
  if (TABLES === 1) say(`${clock()} each of ${games.length} people sees only their own hand, a stranger sees none, and nobody sees the sealed cards`);
}

function checkDeal({ table, hands, refused }: Played, witness: Witness): void {
  const verdict = witness.judge(table);
  if (!verdict.fingerprint || !verdict.salt || verdict.wrong.length || !hands.size) throw new Error(`Seat ${table.chair}: the deal does not check out ${JSON.stringify(verdict)}`);
  if (refused.length > 1) say(`${clock()} seat ${table.chair} was refused: ${refused.join(' | ')}`);
}

async function playTable(no: number): Promise<string> {
  const games = Array.from({ length: PEOPLE }, () => new Game(Keypair.generate()));
  const [host, ...friends] = games as [Game, ...Game[]];
  await Promise.all(games.map((game) => game.signIn()));
  const began = Date.now();
  const ticket = await host.open([3, 2, 0, 1]);
  const { key } = ticket;
  const opened = Date.now() - began;
  // Friends arrive one by one, by link: all they know is what it says.
  for (const [index, friend] of friends.entries()) await friend.join(ticket, index + 1);
  const joined = Date.now() - began - opened;
  const seats = games.map((game, chair) => { let seen = 0; return playOut(game, chair, LIMIT_MS, chair ? undefined : (table) => { seen = tell(table, seen); }); });
  await host.deal();
  let first = 0;
  while (!first && Date.now() - began < 60_000) {
    if (host.state && host.state.phase > PHASE.shuffling && (await host.peek(handPda(key, 0)))) first = Date.now() - began - opened - joined;
    else await pause(100);
  }
  await snoop(games);
  const played = await Promise.all(seats);
  played.forEach((one, chair) => checkDeal(one, (games[chair] as Game).witness));
  await Promise.all(games.map((game) => game.collect()));
  const trophies = await Promise.all(games.map((game) => game.trophies()));
  if (trophies.some(({ games: count }) => count !== 1) || trophies.reduce((sum, { wins }) => sum + wins, 0) !== Number((played[0]?.table.winner ?? 9) < PEOPLE)) throw new Error('The trophies are wrong');
  await host.clear(key);
  if (await host.visit(key)) throw new Error('The table was not cleared');
  return `table ${no}: opened ${opened} ms, ${friends.length} joined ${joined} ms, cards ${first} ms, ${Math.round((Date.now() - began) / 1000)} s in all, round ${played[0]?.table.round}, hats ${trophies.map(({ hats }) => hats.join('')).join(' ')}`;
}

run(async () => {
  const ends = await Promise.allSettled(Array.from({ length: TABLES }, (_, no) => playTable(no + 1)));
  for (const end of ends) say(`${clock()} ${end.status === 'fulfilled' ? end.value : `FAILED ${String(end.reason)}`}`);
  if (process.env.LOUD) for (const row of [...useTxLog.getState().rows].reverse()) say(`  ${row.name.padEnd(8)} ${String(row.ms).padStart(6)} ms  ${row.status}`);
  if (ends.some(({ status }) => status === 'rejected')) throw new Error('Not every table finished');
});
