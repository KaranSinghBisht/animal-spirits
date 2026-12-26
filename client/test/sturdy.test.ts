import { Connection, PublicKey } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { BUSY, explain, ROLLUP_BUSY, sturdyFetch, Told, UNKNOWN } from '../src/chain/sturdy';

const busy = () => new Response('{"jsonrpc":"2.0","error":{"code":429,"message":"Too many requests"}}', { status: 429 });
const fine = () => new Response('{"jsonrpc":"2.0","id":1,"result":{"context":{"slot":1},"value":7}}');
const instantly = () => Promise.resolve();

describe('busy devnet servers', () => {
  it('asks the second server at once when the first turns us away', async () => {
    const ask = vi.fn(async (url: unknown) => (url === 'https://one.test' ? busy() : fine()));
    const answer = await sturdyFetch(['https://one.test', 'https://two.test'], { ask: ask as never, wait: instantly })('https://one.test');
    expect(answer.status).toBe(200);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('keeps trying through dropped connections, then says so in plain words', async () => {
    let calls = 0;
    const ask = async () => { calls += 1; if (calls % 2) throw new TypeError('Failed to fetch'); return busy(); };
    await expect(sturdyFetch(['https://one.test', 'https://two.test'], { ask: ask as never, wait: instantly })('')).rejects.toThrow(BUSY);
    expect(calls).toBe(10);
  });

  it('never shows raw server text', async () => {
    const base = new Connection('https://one.test', { fetch: sturdyFetch(['https://one.test'], { ask: (async () => busy()) as never, wait: instantly }) as never, disableRetryOnRateLimit: true });
    const error: unknown = await base.getBalance(PublicKey.default).catch((caught: unknown) => caught);
    expect(explain(error)).toBe(BUSY);
    expect(explain(new Error('429 : {"jsonrpc":"2.0"}'))).toBe(UNKNOWN);
    expect(explain(new Told('It isn’t your turn.'))).toBe('It isn’t your turn.');
  });
});

describe('a transaction whose answer got lost', () => {
  it('keeps asking instead of calling it failed', async () => {
    const { Keypair } = await import('@solana/web3.js');
    const { send } = await import('../src/chain/send');
    let asked = 0;
    const connection = {
      getLatestBlockhash: async () => ({ blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 1 }),
      sendRawTransaction: vi.fn(async () => 'sent'),
      getSignatureStatuses: async () => {
        asked += 1;
        if (asked < 3) throw new Told(BUSY);
        return { value: [{ err: null, confirmationStatus: 'confirmed' }] };
      },
    };
    await expect(send({ connection: connection as never, signer: Keypair.generate(), instructions: [], name: 'sit', layer: 'rollup' })).resolves.toBeTypeOf('string');
    expect(asked).toBe(3);
    expect(connection.sendRawTransaction).toHaveBeenCalledTimes(1);
  });
});

it('keeps our own words for a busy rollup, even wrapped in the library’s', () => {
  expect(explain(new Error(`failed to get info: ${ROLLUP_BUSY}`))).toBe(ROLLUP_BUSY);
  expect(explain(new Error('0x1771'))).toBe(UNKNOWN);
});
