import { afterEach, describe, expect, it, vi } from 'vitest';
import { keep } from '../src/chain/keep';

const blocked = () => { throw new Error('SecurityError'); };

describe('remembering things', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('still remembers within the visit when the browser blocks storage', () => {
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    keep.set('table', 'one');
    expect(keep.get('table')).toBe('one');
    keep.drop('table');
    expect(keep.get('table')).toBeNull();
  });

  it('prefers a newer value the browser had no space for', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'old', setItem: blocked, removeItem: () => undefined });
    keep.set('table', 'new');
    expect(keep.get('table')).toBe('new');
    keep.drop('table');
  });

  it('believes the browser when storage works', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => kept.set(name, value), removeItem: (name: string) => kept.delete(name) });
    keep.set('table', 'two');
    kept.clear();
    expect(keep.get('table')).toBeNull();
  });
});
