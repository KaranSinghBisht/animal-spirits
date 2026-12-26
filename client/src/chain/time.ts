/** Seconds the rollup's clock runs ahead of this computer's. Plenty of computers are a minute or more out. */
let ahead = 0;

export function setTableClock(rollupSeconds: number): void {
  ahead = rollupSeconds - Date.now() / 1000;
}

/** The time at the table, in seconds. Use it for anything the program timed. */
export const tableNow = (): number => Date.now() / 1000 + ahead;
