const NAME = 'table';

/** Whatever this page's address names as a table, unchecked. Anyone can write anything there. Kept free of Solana code: the front page asks too. */
export const askedFor = (): string | null => new URLSearchParams(location.search).get(NAME);

/** Puts the table in the address bar too, so a reload or a copied address leads back to it. Returns the link for friends. */
export function showInvite(table: string): string {
  put(table);
  return `${location.origin}/?${NAME}=${table}`;
}

export function hideInvite(): void {
  if (askedFor() !== null) put(null);
}

function put(table: string | null): void {
  const url = new URL(location.href);
  if (table) url.searchParams.set(NAME, table);
  else url.searchParams.delete(NAME);
  history.replaceState(history.state, '', url);
}
