import { PublicKey } from '@solana/web3.js';
import deployed from '../gen/deployed.json';

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const node = typeof process === 'undefined' ? {} : process.env;

/** Our program, MagicBlock's programs, the randomness and the prices have the same addresses on both. */
export const NETWORKS = {
  devnet: {
    called: 'Solana devnet', tee: 'https://devnet-tee.magicblock.app',
    solana: 'https://rpc.magicblock.app/devnet', genesis: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
  },
  mainnet: {
    called: 'Solana', tee: 'https://mainnet-tee.magicblock.app',
    solana: 'https://api.mainnet-beta.solana.com', genesis: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
  },
};
export type NetworkName = keyof typeof NETWORKS;

export function networkNamed(name: string): NetworkName {
  if (!Object.hasOwn(NETWORKS, name)) throw new Error(`There is no network called ${name}. Use devnet or mainnet.`);
  return name as NetworkName;
}

/** The site runs on the one in deployed.json. The other is for trying things out. */
export const NETWORK = networkNamed(env.VITE_NETWORK || node.NETWORK || deployed.network);

/** The whole game runs here. The page never needs Solana itself. */
export const TEE_RPC = (env.VITE_TEE_RPC || node.TEE_RPC || NETWORKS[NETWORK].tee).replace(/\/$/, '');
/** Set only while we try out a new version of the program next to the real one. */
export const PROGRAM_ID = new PublicKey(env.VITE_PROGRAM_ID || node.PROGRAM_ID || deployed.program);

export const VALIDATOR = new PublicKey('MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo');
export const ORACLE_QUEUE = new PublicKey('5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc');
export const DELEGATION_PROGRAM = new PublicKey('DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh');
export const PERMISSION_PROGRAM = new PublicKey('ACLseoPoyC3cBqoUtkbjZ4aDrkurZW86v19pXz2XQnp1');
export const MAGIC_PROGRAM = new PublicKey('Magic11111111111111111111111111111111111111');
/** Holds the deposits of accounts that live only on the rollup. */
export const DEPOSITS = new PublicKey('MagicVau1t999999999999999999999999999999999');

/** SOL, BTC, ETH and gold prices, kept live on the rollup by MagicBlock's Pyth pusher. */
export const FEEDS = [
  'ENYwebBThHzmzwPLAQvCucUTsjyfBSZdD9ViXksS4jPu',
  '71wtTRDY8Gxgw56bXFt2oc6qeAbTxzStdNiC425Z51sr',
  '5vaYr1hpv8yrSpu8w3K95x22byYxUJCCNCSYJtqVWPvG',
  '9Eko45pM9kMQpz9N5d6Rcki8FMKUeyFb1tWhvixhBHBn',
].map((key) => new PublicKey(key));
