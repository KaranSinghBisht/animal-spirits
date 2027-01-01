import { beforeEach, describe, expect, it } from 'vitest';
import { fromChair, PHASE, type TableState } from '../src/chain/state';
import { deck } from '../src/chain/verify';
import { Witness } from '../src/chain/witness';
import { aTable, pretendStorage } from './a-table';
import deals from './deals.json';

const bytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
type Dealt = TableState & { decks: number[][] };
const [honest, other, friendly] = deals.map((deal) => ({
  ...aTable(), phase: PHASE.over, vrf: bytes(deal.vrf), salts: deal.salts.map(bytes), commitment: bytes(deal.commitment), decks: deal.decks,
})) as unknown as [Dealt, Dealt, Dealt];

function watchGame(): Witness {
  const witness = Witness.at('table');
  witness.sent(honest.salts[0] as Uint8Array);
  witness.sawTable({ ...honest, phase: PHASE.shuffling, commitment: new Uint8Array(32) });
  witness.sawTable({ ...honest, phase: PHASE.dealing });
  [1, 2].forEach((round) => witness.sawHand({ round, cards: honest.decks[round - 1]!.slice(0, 5), left: 31 }));
  return witness;
}

describe('checking the deal against what this browser saw', () => {
  beforeEach(() => void pretendStorage());

  it('passes an honest game, even after a refresh', () => {
    watchGame();
    expect(Witness.at('table').judge(honest)).toEqual({ fingerprint: true, salt: true, hands: 2, wrong: [] });
  });

  it('checks a friend by the seat they really had', () => {
    const table = { ...fromChair(friendly, 2), decks: friendly.decks };
    const witness = Witness.at('friends');
    witness.sent(friendly.salts[2] as Uint8Array);
    witness.sawTable({ ...table, phase: PHASE.dealing });
    witness.sawHand({ round: 1, cards: friendly.decks[0]!.slice(10, 15), left: 31 });
    expect(witness.judge(table)).toEqual({ fingerprint: true, salt: true, hands: 1, wrong: [] });
    expect(witness.judge(friendly)).toMatchObject({ salt: false, wrong: [1] });
  });

  it('catches a dealer who swaps the whole shuffle, fingerprint included', () => {
    const verdict = watchGame().judge(other);
    expect([verdict.fingerprint, verdict.salt]).toEqual([false, false]);
    expect(verdict.wrong.length).toBeGreaterThan(0);
  });

  it('catches a hand that did not come from the shuffle', () => {
    const witness = watchGame();
    witness.sawHand({ round: 3, cards: deck(new Uint8Array(32), 3).slice(0, 5), left: 31 });
    expect(witness.judge(honest).wrong).toEqual([3]);
  });

  it('does not count rounds dealt after you are out', () => {
    const witness = watchGame();
    witness.sawHand({ round: 3, cards: honest.decks[2]!.slice(0, 5), left: 0 });
    expect(witness.judge(honest).hands).toBe(2);
  });

  it('says nothing about what it did not see', () => {
    watchGame();
    expect(Witness.at('another table').judge(honest)).toEqual({ fingerprint: null, salt: null, hands: 0, wrong: [] });
  });
});
