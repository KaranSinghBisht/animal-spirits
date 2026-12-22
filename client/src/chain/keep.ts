/** Only what the browser refused to store. It lasts until the page closes. */
const refused = new Map<string, string>();

/** What this browser remembers between visits. Some browsers block storage, and a game must still work there. */
export const keep = {
  get(name: string): string | null {
    // A refused value is newer than whatever the browser still holds.
    const newer = refused.get(name);
    if (newer !== undefined) return newer;
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  set(name: string, value: string): void {
    try {
      localStorage.setItem(name, value);
      refused.delete(name);
    } catch {
      refused.set(name, value);
    }
  },
  drop(name: string): void {
    refused.delete(name);
    try {
      localStorage.removeItem(name);
    } catch {
      return; // Nothing could have been stored.
    }
  },
};
