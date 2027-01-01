import { Told } from '../chain/sturdy';
import { canDraw } from '../scene/device';
import type { Bar } from '../scene/types';
import { askedFor } from './invite';
import { recover, struggled } from './recover';
import type { Session } from './session';
import { useScreen } from './store';

const NO_PICTURE = 'This browser can’t draw the 3D bar. Try Chrome, Safari or Firefox, and check that hardware acceleration is on.';
const NOT_OPENING = 'The bar would not open. Check your connection, then reload the page.';
const TOO_HEAVY = 'Your device ran out of memory for the 3D bar. Close a few tabs or apps, then reload the page. A game in progress will be waiting.';

export interface Opening {
  bar: Promise<Bar>;
  session: Promise<Session>;
  close(): void;
}

/** Fetches the 3D bar and the Solana code behind the front page, which needs neither to be read or clicked. */
export function openBar(host: HTMLElement): Opening {
  const { set } = useScreen.getState();
  // Somebody with a link should never see the front page first and sit down at a table of their own by mistake.
  if (askedFor() !== null) set({ stage: 'seating', company: 'invited', step: 'Looking for your friend’s table' });
  let made: Bar | undefined;
  let joined: Session | undefined;
  let closed = false;
  const shut = (problem: string): void => {
    if (closed) return;
    closed = true;
    joined?.close();
    set({ stage: 'error', bar: 'shut', problem });
  };

  const bar = (canDraw() ? import('../scene') : Promise.reject(new Told(NO_PICTURE))).then(({ createBar }) => {
    const { sound, lite } = useScreen.getState();
    made = createBar(host, { lite, opening: (share) => set({ opened: share }), lost: () => recover(() => shut(TOO_HEAVY)) });
    if (closed) made.dispose();
    made.setSound(sound);
    return made;
  });
  // Asked for at the same time as the bar, so neither waits for the other to download.
  const chain = import('./session');
  const session = bar.then(async (open) => {
    joined = new (await chain).Session(open);
    if (closed) joined.close();
    return joined;
  });

  if (struggled()) set({ lite: true });
  chain.catch(() => undefined);
  session.catch(() => undefined);
  void Promise.all([bar.then((open) => open.ready), session]).then(
    () => { if (!closed) set({ bar: 'open' }); },
    (error: unknown) => shut(error instanceof Told ? error.message : NOT_OPENING),
  );
  return {
    bar, session,
    close: () => {
      closed = true;
      joined?.close();
      made?.dispose();
    },
  };
}
