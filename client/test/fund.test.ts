import { Keypair, SystemProgram, type Transaction } from '@solana/web3.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LOAN, ONE_GAME } from '../src/chain/purse';

const chain = { theirs: 0, ours: 0, sent: [] as Transaction[], fails: false };
vi.mock('@solana/web3.js', async (original) => {
  const real = await original<typeof import('@solana/web3.js')>();
  return {
    ...real,
    Connection: class {
      getMultipleAccountsInfo = async () => [chain.theirs ? { lamports: chain.theirs } : null, { lamports: chain.ours }];
      sendTransaction = async (transaction: Transaction) => {
        if (chain.fails) throw new Error('busy');
        chain.sent.push(transaction);
        return 'signature';
      };
    },
  };
});
const { lend } = await import('../server/fund');

const guest = (): string => Keypair.generate().publicKey.toBase58();
const lent = (): number[] => chain.sent.map((transaction) => {
  const [move] = transaction.instructions;
  expect(move?.programId.equals(SystemProgram.programId)).toBe(true);
  return Number(move?.data.readBigUInt64LE(4));
});

describe('the lending drawer', () => {
  beforeEach(() => {
    Object.assign(chain, { theirs: 0, ours: 1_000_000_000, sent: [], fails: false });
    process.env.FUNDER_KEY = JSON.stringify(Array.from(Keypair.generate().secretKey));
  });

  it('lends a new key one game', async () => {
    expect(await lend({ to: guest() }, 'a')).toMatchObject({ status: 200 });
    expect(lent()).toEqual([LOAN]);
  });

  it('only tops up a key that has something left', async () => {
    chain.theirs = 5_000_000;
    await lend({ to: guest() }, 'b');
    expect(lent()).toEqual([LOAN - 5_000_000]);
  });

  it('lends nothing to a key that can already play', async () => {
    chain.theirs = ONE_GAME;
    expect(await lend({ to: guest() }, 'c')).toEqual({ status: 200 });
    expect(chain.sent).toHaveLength(0);
  });

  it('says the drawer is empty instead of sending a loan that would bounce', async () => {
    chain.ours = LOAN;
    const answer = await lend({ to: guest() }, 'd');
    expect(answer.status).toBe(503);
    expect(answer.error).toContain('lent out');
    expect(chain.sent).toHaveLength(0);
  });

  it('stops one visitor from emptying it, even with requests sent together', async () => {
    const answers = await Promise.all(Array.from({ length: 20 }, () => lend({ to: guest() }, 'greedy')));
    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(12);
    expect((await lend({ to: guest() }, 'someone else')).status).toBe(200);
  });

  it('does not count a loan that was never sent', async () => {
    chain.fails = true;
    for (let tries = 0; tries < 15; tries += 1) expect((await lend({ to: guest() }, 'unlucky')).status).toBe(502);
    chain.fails = false;
    expect((await lend({ to: guest() }, 'unlucky')).status).toBe(200);
  });

  it.each([null, {}, { to: 7 }, { to: 'not an address' }, { to: 'x'.repeat(5000) }])('refuses %j', async (body) => {
    expect((await lend(body, 'e')).status).toBe(400);
  });

  it('never leaks why it is closed', async () => {
    process.env.FUNDER_KEY = 'not json';
    expect(await lend({ to: guest() }, 'f')).toEqual({ status: 503, error: 'The bar’s lending drawer is closed.' });
  });
});
