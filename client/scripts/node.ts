import { Keypair } from '@solana/web3.js';
import { readFileSync } from 'node:fs';

export const say = (line: string): void => void process.stdout.write(`${line}\n`);
export const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

const started = Date.now();
export const clock = (): string => `${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s`;

export function adminKey(): Keypair {
  const file = process.env.ADMIN_KEY;
  if (!file) throw new Error('Set ADMIN_KEY to the deployer keypair file');
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file, 'utf8')) as number[]));
}

/** Scripts have no browser storage. Each run starts with an empty one. */
export function pretendStorage(): void {
  const memory = new Map<string, string>();
  Object.assign(globalThis, { localStorage: {
    getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key),
  } });
}

export function run(main: () => Promise<void>): void {
  main().then(() => process.exit(0), (error: unknown) => {
    say(`${clock()} FAILED: ${error instanceof Error ? error.message : 'unknown'}`);
    process.exit(1);
  });
}
