import { keep } from '../chain/keep';

const LOST_AT = 'animal-spirits.lost';
/** Losing the picture again this soon means another reload won't help. */
const TOO_SOON_MS = 60_000;
/** For a while after losing it, the bar opens in its lightest form. */
const CAREFUL_MS = 30 * 60_000;

/** Written in two places, because a browser that blocks storage still keeps this tab's history through a reload. */
const sinceLost = (): number => {
  const here = (history.state as { lost?: number } | null)?.lost ?? 0;
  return Date.now() - Math.max(here, Number(keep.get(LOST_AT) ?? 0));
};

/**
 * Browsers take the graphics away from a page when memory is short, most often on a phone while another app is open.
 * A reload brings the bar back, and the game with it: the table is on the rollup, not in this page.
 */
export function recover(giveUp: () => void): void {
  const again = sinceLost() < TOO_SOON_MS;
  keep.set(LOST_AT, String(Date.now()));
  history.replaceState({ lost: Date.now() }, '');
  if (again) return giveUp();
  const reload = (): void => location.reload();
  if (document.hidden) document.addEventListener('visibilitychange', reload, { once: true });
  else reload();
}

export const struggled = (): boolean => sinceLost() < CAREFUL_MS;
