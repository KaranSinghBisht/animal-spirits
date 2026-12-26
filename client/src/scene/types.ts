/** The contract between the game (chain + interface) and the 3D bar. The bar knows nothing about Solana. */

export const ASSETS = ['SOL', 'BTC', 'ETH', 'GOLD', 'CASH'] as const;
export type Asset = (typeof ASSETS)[number];

export const ANIMALS = ['bear', 'bull', 'swan', 'crab'] as const;
export type Animal = (typeof ANIMALS)[number];

/** Seen from your chair, in playing order: 0 is you, 1 left, 2 across, 3 right. */
export type Seat = 0 | 1 | 2 | 3;

export interface Player {
  animal: Animal;
  /** Hats won at earlier tables, worn as a stack on top of the animal's own. */
  hats: Animal[];
}

export type View = 'lobby' | 'seat' | 'table' | 'wide';

export interface Bar {
  /** Models loaded and first frame drawn. */
  ready: Promise<void>;
  /** Seat four players. Animals already seated in the lobby are replaced. */
  seat(players: [Player, Player, Player, Player]): Promise<void>;
  view(name: View): Promise<void>;
  /** The dealer deals `counts[seat]` cards to each seat. Your cards land face up in your fan, in this order. */
  deal(counts: [number, number, number, number], hand: Asset[]): Promise<void>;
  /** The price board and the plaque on the felt show the asset the table is calling. */
  callAsset(asset: Asset): void;
  /** Whose turn it is. null clears it. */
  turn(seat: Seat | null): void;
  /** Cards slide face down to the pile. For you, `cards` says which fan positions leave. */
  play(seat: Seat, count: number, cards?: number[]): Promise<void>;
  /** The animal's give-away: ear twitch, snort, looking away, claw tap. */
  tell(seat: Seat): void;
  accuse(seat: Seat, against: Seat): Promise<void>;
  /** The dealer turns over the last play. */
  flip(cards: Asset[], lied: boolean): Promise<void>;
  /** Band stops, everyone turns, the phone rings and the animal lifts the receiver. */
  ring(seat: Seat): Promise<void>;
  /** Wrong number (relief, band resumes) or the floor opens (trapdoor, hat stays, band resumes). */
  answer(seat: Seat, fatal: boolean): Promise<void>;
  win(seat: Seat): Promise<void>;
  /** Camera leans over a rival's shoulder; the cards are blank and the dealer shakes its head. `begun` runs as the camera sets off. */
  peek(seat: Seat, begun?: () => void): Promise<void>;
  unpeek(): Promise<void>;
  /** Clicks on your fan, by position; and clicks on a rival's cards. */
  onCard(listener: (index: number) => void): void;
  onRival(listener: (seat: Seat) => void): void;
  setSelected(indexes: number[]): void;
  /** Positions that match the called asset (or cash) glow. */
  setHonest(indexes: number[]): void;
  setSpeed(multiplier: number): void;
  setSound(on: boolean): void;
  /** Freezes the crowd and drops effects for slow machines. */
  setLite(on: boolean): void;
  dispose(): void;
}

export interface BarOptions {
  /** Start in the lightest form, for a device that has already run out of memory. */
  lite?: boolean;
  /** How much of the bar has arrived, from 0 to 1. */
  opening?(share: number): void;
  /** The browser took the graphics away, usually to free memory. Nothing more will be drawn. */
  lost?(): void;
}

export type CreateBar = (host: HTMLElement, options?: BarOptions) => Bar;
