import { PublicKey } from '@solana/web3.js';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { topUp } from '../scripts/topup';
import { NETWORK, networkNamed, NETWORKS, PROGRAM_ID, TEE_RPC } from '../src/chain/config';
import deployed from '../src/gen/deployed.json';
import idl from '../src/gen/animal_spirits.json';
import vercel from '../vercel.json';

describe('the network', () => {
  it('is the one in deployed.json, for the site and the scripts', () => {
    expect(NETWORK).toBe(deployed.network);
    expect(TEE_RPC).toBe(NETWORKS[networkNamed(deployed.network)].tee);
  });

  it('refuses a name it does not know, rather than quietly using another', () => {
    for (const name of ['main', 'Mainnet', '', 'toString']) expect(() => networkNamed(name)).toThrow('no network called');
  });

  it('may be reached by the page on either network', () => {
    const policy = vercel.headers.flatMap(({ headers }) => headers).find(({ key }) => key === 'Content-Security-Policy')?.value ?? '';
    const allowed = /connect-src ([^;]*)/.exec(policy)?.[1]?.split(' ') ?? [];
    for (const { tee } of Object.values(NETWORKS)) expect(allowed).toEqual(expect.arrayContaining([tee, tee.replace('https:', 'wss:')]));
  });

  it('is told apart by the same fingerprint in the page’s scripts and the deploy script', () => {
    const script = readFileSync('../scripts/deploy.sh', 'utf8');
    for (const [name, { genesis }] of Object.entries(NETWORKS)) expect(script).toMatch(new RegExp(`${name}\\) .*genesis=${genesis} `));
  });

  it('has one program address, and the interface file was built for it', () => {
    expect(idl.address).toBe(deployed.program);
    const own = Array.from(new PublicKey(deployed.program).toBytes());
    const lend = idl.instructions.find(({ name }) => name === 'lend_bar');
    expect(JSON.stringify(lend)).toContain(JSON.stringify(own));
    expect(PROGRAM_ID.toBase58()).toBe(deployed.program);
  });
});

describe('topping up the bar', () => {
  const key = (byte: number): PublicKey => new PublicKey(new Uint8Array(32).fill(byte));
  const salt = new Uint8Array(32).fill(3);

  it('sends what MagicBlock’s own SDK (0.20.2) would send', () => {
    const { programId, keys, data } = topUp(key(1), key(2), 50_000_000, salt);
    expect(programId.toBase58()).toBe('SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2');
    expect(data.toString('hex')).toBe('1480f0fa02000000000303030303030303030303030303030303030303030303030303030303030303');
    expect(keys.map(({ pubkey, isSigner, isWritable }) => `${pubkey.toBase58()}${isSigner ? ' signs' : ''}${isWritable ? ' writes' : ''}`)).toEqual([
      '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi signs writes',
      '4RvdEGaUyChj3AketeBZoY1EotNtPveMFUXL8DVetrAp writes',
      'GNGqSPFhFbzkZk4APFLnD2fN4G9Gd5n1nrYfy2Bf2fu4 writes',
      'SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2',
      '7XDTY1fradbuZrcDg5frK2UPeXoiSgSoJpqJU5Wk4pAt writes',
      '5TKAUWCuknvtCuMJ5wF1UoKGG4xg2LFt5DsxkKhTgVS7 writes',
      'DGhHwvVLKBfXLrihWRdDwsQd6b8nUffFHq47HDWtWRKP writes',
      'DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh',
      '11111111111111111111111111111111',
      '8qbHbw2BbbTHBW1sbeqakYXVKRQM8Ne7pLK7m6CVfeR writes',
      '3ViuwDgg8NZuLWkEHjs5UyQNJaKueGapTNy9x3j19wQ5',
    ]);
  });

  it('uses a new salt every time, because each one works only once', () => {
    const [one, other] = [topUp(key(1), key(2), 1), topUp(key(1), key(2), 1)];
    expect(one.data.equals(other.data)).toBe(false);
    expect(one.keys[2]?.pubkey.equals(other.keys[2]?.pubkey ?? key(9))).toBe(false);
  });
});
