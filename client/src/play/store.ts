import { create } from 'zustand';
import type { HandState, TableState } from '../chain/state';
import type { Animal, Seat } from '../scene/types';

export type Stage = 'lobby' | 'pick' | 'seating' | 'playing' | 'over' | 'error';

/** 'null' only when the rollup really answered null. A failed request says so. */
export type PeekResult = 'null' | 'readable' | 'no answer';

/** What the screen shows. The table on the rollup can be a few beats ahead of it. */
export interface Screen {
  stage: Stage;
  /** The 3D bar opens behind the front page. 'shut' means it never will, and only a reload can help. */
  bar: 'opening' | 'open' | 'shut';
  /** How much of it has arrived, from 0 to 1. */
  opened: number;
  step: string;
  problem: string | null;
  animals: Animal[];
  table: TableState | null;
  hand: HandState | null;
  /** The line under the action, like a film caption. */
  caption: string;
  asset: number | null;
  turn: Seat | null;
  alive: boolean[];
  counts: number[];
  calls: number[];
  selected: number[];
  /** The picture has caught up and it's your move. */
  yourMove: boolean;
  sending: boolean;
  /** Over a rival's shoulder, from the click until the camera is back. */
  leaning: boolean;
  peeking: Seat | null;
  peekResult: PeekResult | null;
  sound: boolean;
  lite: boolean;
  payout: 'none' | 'paying' | 'paid' | 'failed';
  payoutTx: string | null;
  set(change: Partial<Screen>): void;
}

/** Everything one game leaves on the screen, wiped. */
export const blank = () => ({
  caption: '', asset: null, turn: null, alive: [true, true, true, true], counts: [0, 0, 0, 0], calls: [0, 0, 0, 0], selected: [],
  yourMove: false, sending: false, leaning: false, peeking: null, peekResult: null, payout: 'none' as const, payoutTx: null, table: null, hand: null, problem: null,
});

export const useScreen = create<Screen>((set) => ({
  stage: 'lobby', bar: 'opening', opened: 0, step: '', animals: ['crab', 'swan', 'bear', 'bull'], sound: true, lite: false,
  ...blank(),
  set: (change) => set(change),
}));
