import { Keypair } from '@solana/web3.js';
import { keep } from './keep';

const SLOT = 'animal-spirits.key';

/** A throwaway key, never holding any SOL, that lives in this browser. It never leaves the page. */
export function guestKey(): Keypair {
  const saved = read();
  if (saved) return saved;
  const key = Keypair.generate();
  keep.set(SLOT, JSON.stringify(Array.from(key.secretKey)));
  return key;
}

function read(): Keypair | null {
  try {
    const bytes: unknown = JSON.parse(keep.get(SLOT) ?? 'null');
    return Array.isArray(bytes) && bytes.length === 64 ? Keypair.fromSecretKey(Uint8Array.from(bytes as number[])) : null;
  } catch {
    return null;
  }
}
