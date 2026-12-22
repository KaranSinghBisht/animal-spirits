import type { Animal, Asset } from '../scene/types';
import { ANIMALS, ASSETS } from '../scene/types';

export const ANIMAL_NAME: Record<Animal, string> = { bear: 'Bear', bull: 'Bull', swan: 'Black Swan', crab: 'Crab' };
export const ANIMAL_LINE: Record<Animal, string> = {
  bear: 'Suspicious of everyone. Calls early and often.',
  bull: 'Bold. Lies with two cards when one would do.',
  swan: 'Slow to call a lie. Likes to play two cards at once.',
  crab: 'Careful. One card at a time, always sideways.',
};
export const ANIMAL_TELL: Record<Animal, string> = {
  bear: 'shifts its eyes', bull: 'snorts', swan: 'looks away', crab: 'taps a claw',
};
export const HAT_NAME: Record<Animal, string> = {
  bear: "Bear's bowler", bull: "Bull's top hat", swan: "Black Swan's veil", crab: "Crab's straw boater",
};

const ONE: Record<Asset, string> = { SOL: 'SOL', BTC: 'Bitcoin', ETH: 'Ether', GOLD: 'gold', CASH: 'cash' };
export const ASSET_NAME = ONE;

export const assetAt = (index: number): Asset => ASSETS[index] ?? 'CASH';
export const animalAt = (index: number): Animal => ANIMALS[index] ?? 'crab';

/** "one Bitcoin", "two Ether" */
export const claim = (count: number, asset: Asset): string => `${count === 2 ? 'two' : 'one'} ${ONE[asset]}`;
/** Each phone an animal answers makes its next one more dangerous: one in three, one in two, certain. */
export const oddsLine = (oneIn: number): string => (oneIn <= 1 ? 'This time the floor opens for certain.' : `One in ${oneIn === 2 ? 'two' : 'three'}, the floor opens.`);
export const nextOdds = (answered: number): string => (answered >= 2 ? 'Next time the floor opens for certain.' : 'Next time it’s one in two.');
