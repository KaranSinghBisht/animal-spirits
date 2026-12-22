import { getAuthToken } from '@magicblock-labs/ephemeral-rollups-sdk';
import { Connection, type Keypair } from '@solana/web3.js';
import nacl from 'tweetnacl';
import { TEE_RPC } from './config';

/** Signs in to the private rollup. It then shows this key only what this key may read. */
export async function openRollup(key: Keypair): Promise<Connection> {
  const { token } = await getAuthToken(TEE_RPC, key.publicKey, (message) => Promise.resolve(nacl.sign.detached(message, key.secretKey)));
  const url = new URL(TEE_RPC);
  url.searchParams.set('token', token);
  const socket = new URL(url);
  socket.protocol = 'wss:';
  return new Connection(url.toString(), { commitment: 'confirmed', wsEndpoint: socket.toString() });
}
