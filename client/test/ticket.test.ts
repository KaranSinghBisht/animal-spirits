import { Keypair } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { finishedWith, PHASE } from '../src/chain/state';
import { newCode, ticketFrom, written } from '../src/chain/ticket';
import { aTable } from './a-table';

describe('what a link says', () => {
  const ticket = { key: Keypair.generate().publicKey, code: newCode() };

  it('comes back the way it was written', () => {
    const read = ticketFrom(written(ticket));
    expect(read?.key.equals(ticket.key)).toBe(true);
    expect(read?.code).toEqual(ticket.code);
    expect(ticketFrom(written({ ...ticket, code: new Uint8Array(8) }))?.code).toEqual(new Uint8Array(8));
  });

  it('is refused if any of it is missing or added', () => {
    const whole = written(ticket);
    const wrong = ['', ticket.key.toBase58(), whole.slice(0, -1), `${whole}0`, whole.replace('.', ''), `<b>${whole}`, `${'1'.repeat(44)}.${'0'.repeat(16)}`];
    expect(wrong.map(ticketFrom)).toEqual(wrong.map(() => null));
  });
});

describe('a table nobody needs any more', () => {
  const now = 100_000;
  const at = (phase: number, ago: number, more = {}): boolean => finishedWith(aTable({ phase, openedAt: now - ago, nextAt: now - ago, ...more }), now);

  it('is cleared by the same clock as the program', () => {
    expect([at(PHASE.seated, 899), at(PHASE.seated, 901)]).toEqual([false, true]);
    expect([at(PHASE.shuffling, 119), at(PHASE.shuffling, 121)]).toEqual([false, true]);
    expect([at(PHASE.turn, 1799), at(PHASE.turn, 1801)]).toEqual([false, true]);
    expect([at(PHASE.over, 299), at(PHASE.over, 301)]).toEqual([false, true]);
  });

  it('goes at once when everyone has picked up their hats', () => {
    const people = ['me', 'friend', null, null];
    expect(at(PHASE.over, 1, { people, collected: [true, false, false, false] })).toBe(false);
    expect(at(PHASE.over, 1, { people, collected: [true, true, false, false] })).toBe(true);
  });
});
