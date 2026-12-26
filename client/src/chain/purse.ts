/**
 * What a guest's key must hold for one game, in lamports. Measured on devnet, Dec 26: a first game takes 0.0159 to sit down.
 * Being paid can need 0.0023 more for three hats, and Solana won't let a key fall below 0.0004. The rest is for safety.
 */
export const ONE_GAME = 20_000_000;
/** What our own wallet lends: one game, so it reaches as many people as it can. */
export const LOAN = 22_000_000;
/** What we ask the public faucet for: enough for about three games. */
export const GIFT = 50_000_000;
