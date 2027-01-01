import { PublicKey } from '@solana/web3.js';

const CODE_SIZE = 8;
const SHAPE = /^([1-9A-HJ-NP-Za-km-z]{32,44})\.([0-9a-f]{16})$/;

/** What a link to a table holds: where it is, and the code to sit down there. Anyone can list the tables, but not their codes. */
export interface Ticket { key: PublicKey; code: Uint8Array }

export const newCode = (): Uint8Array => crypto.getRandomValues(new Uint8Array(CODE_SIZE));

export const written = ({ key, code }: Ticket): string => `${key.toBase58()}.${Array.from(code, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;

/** Reads what `written` wrote, or null if somebody typed, cut off or stored anything else. */
export function ticketFrom(text: string): Ticket | null {
  const [, address, code] = SHAPE.exec(text) ?? [];
  if (!address || !code) return null;
  try {
    return { key: new PublicKey(address), code: Uint8Array.from(code.match(/../g) ?? [], (byte) => parseInt(byte, 16)) };
  } catch {
    return null;
  }
}
