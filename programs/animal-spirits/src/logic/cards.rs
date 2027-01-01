//! Everything random comes from one seed: every shuffle, every phone call and every house animal's mood.

use sha2::{Digest, Sha256};

use crate::state::{HAND_SIZE, SEATS};

pub const DECK: usize = 20;
pub const CASH: u8 = 4;
pub const ASSETS: u8 = 4;
/// Four of the called asset plus four cash.
pub const HONEST: u8 = 8;
/// One phone call in three is the margin call, and it never comes later than the third.
pub const PHONE_CALLS: u8 = 3;

const SHUFFLE: u8 = 1;
const FATAL: u8 = 2;
const ASSET: u8 = 3;
const MOOD: u8 = 4;

/// The random draw plus every person's own bytes, in seat order. A house animal's are zero.
pub fn seed(vrf: &[u8; 32], salts: &[[u8; 32]; SEATS]) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(vrf);
    for salt in salts {
        hash.update(salt);
    }
    hash.finalize().into()
}

pub fn commitment(seed: &[u8; 32]) -> [u8; 32] {
    Sha256::digest(seed).into()
}

fn draw(seed: &[u8; 32], label: u8, a: u8, b: u8) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(seed);
    hash.update([label, a, b]);
    hash.finalize().into()
}

fn word(bytes: &[u8; 32], index: usize) -> u32 {
    u32::from(bytes[index * 2]) | u32::from(bytes[index * 2 + 1]) << 8
}

/// Four each of SOL, BTC, ETH, gold and cash, shuffled for one round.
pub fn deck(seed: &[u8; 32], round: u8) -> [u8; DECK] {
    let mut cards = [0u8; DECK];
    for (index, card) in cards.iter_mut().enumerate() {
        *card = (index / 4) as u8;
    }
    let low = draw(seed, SHUFFLE, round, 0);
    let high = draw(seed, SHUFFLE, round, 1);
    for index in (1..DECK).rev() {
        let step = DECK - 1 - index;
        let roll = if step < 16 { word(&low, step) } else { word(&high, step - 16) };
        cards.swap(index, roll as usize % (index + 1));
    }
    cards
}

/// Seat s holds cards 5s to 5s+4 of the shuffled deck.
pub fn hands(seed: &[u8; 32], round: u8) -> [[u8; HAND_SIZE]; SEATS] {
    let deck = deck(seed, round);
    let mut hands = [[0u8; HAND_SIZE]; SEATS];
    for (seat, hand) in hands.iter_mut().enumerate() {
        hand.copy_from_slice(&deck[seat * HAND_SIZE..(seat + 1) * HAND_SIZE]);
    }
    hands
}

/// Which of a seat's phone calls is the margin call: 1, 2 or 3.
pub fn fatal_call(seed: &[u8; 32], seat: u8) -> u8 {
    (word(&draw(seed, FATAL, seat, 0), 0) % u32::from(PHONE_CALLS)) as u8 + 1
}

/// Used when no price moved.
pub fn asset_roll(seed: &[u8; 32], round: u8) -> u8 {
    (word(&draw(seed, ASSET, round, 0), 0) % u32::from(ASSETS)) as u8
}

/// Six rolls of 0 to 999 for one house decision.
pub fn mood(seed: &[u8; 32], round: u8, step: u8) -> [u16; 6] {
    let bytes = draw(seed, MOOD, round, step);
    core::array::from_fn(|index| (word(&bytes, index) % 1000) as u16)
}

pub fn honest(card: u8, asset: u8) -> bool {
    card == asset || card == CASH
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_deck_always_holds_four_of_each() {
        for round in 0..200 {
            let mut counts = [0; 5];
            for card in deck(&[7; 32], round) {
                counts[usize::from(card)] += 1;
            }
            assert_eq!(counts, [4; 5]);
        }
    }

    #[test]
    fn every_position_is_fair() {
        let mut first = [0u32; 5];
        let mut last = [0u32; 5];
        for n in 0..8000u32 {
            let mut key = [0u8; 32];
            key[..4].copy_from_slice(&n.to_le_bytes());
            let deck = deck(&key, 1);
            first[usize::from(deck[0])] += 1;
            last[usize::from(deck[19])] += 1;
        }
        for count in first.iter().chain(last.iter()) {
            assert!((1450..1750).contains(count), "{count}");
        }
    }

    #[test]
    fn the_margin_call_is_one_in_three() {
        let mut counts = [0u32; 3];
        for n in 0..9000u32 {
            let mut key = [0u8; 32];
            key[..4].copy_from_slice(&n.to_le_bytes());
            counts[usize::from(fatal_call(&key, 2)) - 1] += 1;
        }
        for count in counts {
            assert!((2850..3150).contains(&count), "{count}");
        }
    }
}
