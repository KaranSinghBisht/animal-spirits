import { PublicKey } from '@solana/web3.js';
import deployed from '../gen/deployed.json';

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const BASE_RPC = env.VITE_BASE_RPC || 'https://api.devnet.solana.com';
/** Asked when the first server is too busy. This one is MagicBlock's. */
export const SPARE_RPC = 'https://rpc.magicblock.app/devnet';
export const TEE_RPC = (env.VITE_TEE_RPC || 'https://devnet-tee.magicblock.app').replace(/\/$/, '');

export const PROGRAM_ID = new PublicKey(deployed.program);
/** Five card tokens in the order SOL, BTC, ETH, gold, cash; four hats in the order bear, bull, swan, crab. */
export const CARD_MINTS = deployed.cards.map((key) => new PublicKey(key));
export const HAT_MINTS = deployed.hats.map((key) => new PublicKey(key));
export const LOOKUP_TABLE = deployed.lookup ? new PublicKey(deployed.lookup) : null;

export const VALIDATOR = new PublicKey('MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo');
export const ORACLE_QUEUE = new PublicKey('5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc');
export const DELEGATION_PROGRAM = new PublicKey('DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh');
export const PERMISSION_PROGRAM = new PublicKey('ACLseoPoyC3cBqoUtkbjZ4aDrkurZW86v19pXz2XQnp1');
export const TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

/** SOL, BTC, ETH and gold prices, kept live on the rollup by MagicBlock's Pyth pusher. */
export const FEEDS = [
  'ENYwebBThHzmzwPLAQvCucUTsjyfBSZdD9ViXksS4jPu',
  '71wtTRDY8Gxgw56bXFt2oc6qeAbTxzStdNiC425Z51sr',
  '5vaYr1hpv8yrSpu8w3K95x22byYxUJCCNCSYJtqVWPvG',
  '9Eko45pM9kMQpz9N5d6Rcki8FMKUeyFb1tWhvixhBHBn',
].map((key) => new PublicKey(key));

/** One card of each asset, in the token's smallest unit. The same numbers are in the program. */
export const CARD_UNITS = [100_000_000, 10_000, 400_000, 1_500, 5_000_000];
export const CARD_DECIMALS = [9, 8, 8, 6, 6];
