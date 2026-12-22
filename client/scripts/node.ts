import { Keypair } from '@solana/web3.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const say = (line: string): void => void process.stdout.write(`${line}\n`);
export const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export const readKey = (file: string): Keypair => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file, 'utf8')) as number[]));

/** Keys stay in `game/.secrets/`, which git ignores. */
export function keepKey(name: string): Keypair {
  const file = `../.secrets/${name}.json`;
  if (existsSync(file)) return readKey(file);
  const key = Keypair.generate();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(Array.from(key.secretKey)), { mode: 0o600 });
  return key;
}

export function adminKey(): Keypair {
  const file = process.env.ADMIN_KEY;
  if (!file) throw new Error('Set ADMIN_KEY to the deployer keypair file');
  return readKey(file);
}
