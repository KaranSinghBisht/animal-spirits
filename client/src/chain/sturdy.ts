/** An error in words we wrote for the person playing. Anything else is replaced before it reaches the screen. */
export class Told extends Error {}

/** The program said no. `code` is its own name for the reason. */
export class Refused extends Told {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export const BUSY = 'Solana devnet is busy. Wait a few seconds, then try again.';
export const ROLLUP_BUSY = 'The private rollup isn’t answering. Wait a few seconds, then try again.';
export const UNKNOWN = 'Something went wrong. Wait a few seconds, then try again.';

const ROUNDS = 5;
const FIRST_WAIT_MS = 350;
const PATIENCE_MS = 8000;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** What to show for any error. The Solana library wraps ours in its own words, so look inside for the busy ones. */
export function explain(error: unknown): string {
  if (error instanceof Told) return error.message;
  const said = error instanceof Error ? error.message : '';
  return [BUSY, ROLLUP_BUSY].find((line) => said.includes(line)) ?? UNKNOWN;
}

interface Sturdy {
  ask?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
  /** What to say when nobody answers. */
  busy?: string;
}

/**
 * Public devnet servers turn busy visitors away. This asks the next server at once, and if they are all busy
 * it waits a little longer each round. Sending the same signed transaction twice is harmless: it can only land once.
 */
export function sturdyFetch(urls: string[], { ask = (...args) => fetch(...args), wait = pause, busy = BUSY }: Sturdy = {}): typeof fetch {
  return async (_url, init) => {
    for (let round = 0; round < ROUNDS; round += 1) {
      if (round > 0) await wait(FIRST_WAIT_MS * 2 ** (round - 1));
      for (const url of urls) {
        const answer = await ask(url, { ...init, signal: AbortSignal.timeout(PATIENCE_MS) }).catch(() => null);
        if (answer?.ok) return answer;
      }
    }
    throw new Told(busy);
  };
}
