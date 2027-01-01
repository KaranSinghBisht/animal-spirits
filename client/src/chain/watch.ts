import type { AccountInfo, Connection, PublicKey } from '@solana/web3.js';

const POLL_MS = 500;
/** A slow rollup gets asked less, not more. Two, so one lost request can't silence the page. */
const POLLS_AT_ONCE = 2;

/** Calls `heard` with the place in `keys` and the new contents whenever an account changes. Returns the way to stop. */
export function watchAccounts(rollup: Connection, keys: PublicKey[], heard: (which: number, data: Buffer) => void): () => void {
  const seen = new Map<number, string>();
  const newest = new Map<number, number>();
  let listening = true;
  const take = (which: number, info: AccountInfo<Buffer> | null, slot: number): void => {
    // A poll that was already on its way must not speak up after the game has moved on.
    if (!listening || !info || info.data.length === 0) return;
    // The socket and the poll race each other. An answer from an older block must not undo a newer one.
    if (slot < (newest.get(which) ?? 0)) return;
    newest.set(which, slot);
    const print = info.data.toString('base64');
    if (seen.get(which) === print) return;
    seen.set(which, print);
    heard(which, info.data);
  };
  const ids = keys.map((key, which) => rollup.onAccountChange(key, (info, { slot }) => take(which, info, slot), { commitment: 'confirmed' }));
  let asking = 0;
  const poll = setInterval(() => {
    if (asking === POLLS_AT_ONCE) return;
    asking += 1;
    void rollup.getMultipleAccountsInfoAndContext(keys, 'confirmed')
      .then(({ context, value }) => value.forEach((info, which) => take(which, info, context.slot))).catch(() => undefined).finally(() => (asking -= 1));
  }, POLL_MS);
  return () => {
    listening = false;
    clearInterval(poll);
    ids.forEach((id) => void rollup.removeAccountChangeListener(id).catch(() => undefined));
  };
}
