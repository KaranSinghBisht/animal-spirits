//! How the house animals think. `decide` is given one animal's own cards and what everyone can see, nothing else.

use super::cards::{honest, HONEST};
use crate::state::HAND_SIZE;

pub struct Style {
    /// Chance of lying with honest cards in hand, per thousand.
    lie: u16,
    /// Calls when its suspicion passes this, per thousand.
    trust: i32,
    /// Chance of playing two cards when it can, per thousand.
    double: u16,
}

/// Bear, bull, swan, crab.
pub const STYLES: [Style; 4] = [
    Style { lie: 220, trust: 402, double: 350 },
    Style { lie: 270, trust: 425, double: 360 },
    Style { lie: 260, trust: 455, double: 450 },
    Style { lie: 220, trust: 430, double: 0 },
];

pub struct Sees<'a> {
    pub animal: u8,
    /// This animal's own five cards, and which it still holds.
    pub hand: &'a [u8; HAND_SIZE],
    pub left: u8,
    pub asset: u8,
    /// Cards in the last claim, or 0 if the round is fresh.
    pub last_count: u8,
    pub claimed: u8,
    pub must_call: bool,
    pub mood: [u16; 6],
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Move {
    Call,
    Play(u8),
}

pub fn decide(sees: &Sees) -> Move {
    let style = &STYLES[usize::from(sees.animal) % 4];
    if sees.last_count > 0 && (sees.must_call || suspicion(sees) > style.trust) {
        return Move::Call;
    }
    Move::Play(pick(sees, style))
}

/// How likely the last claim is a lie, judged from its own cards, blurred by mood.
fn suspicion(sees: &Sees) -> i32 {
    let mine = sees.hand.iter().filter(|card| honest(**card, sees.asset)).count() as i32;
    let out = i32::from(HONEST) - mine;
    let count = i32::from(sees.last_count);
    let truth = if out < count {
        0
    } else if count == 1 {
        1000 * out / 15
    } else {
        1000 * out * (out - 1) / (15 * 14)
    };
    let crowded = (i32::from(sees.claimed) + mine - 5).max(0) * 90;
    let blur = (i32::from(sees.mood[0]) + i32::from(sees.mood[1]) - 1000) * 22 / 100;
    (1000 - truth) * 58 / 100 + crowded + blur
}

/// The cards to play, as a bit mask.
fn pick(sees: &Sees, style: &Style) -> u8 {
    let held = |wanted: bool| {
        (0..HAND_SIZE as u8).filter(move |index| {
            sees.left >> index & 1 == 1 && honest(sees.hand[usize::from(*index)], sees.asset) == wanted
        })
    };
    let good = held(true).count();
    let bad = held(false).count();
    let lying = bad > 0 && (good == 0 || sees.mood[2] < style.lie);
    let count = if sees.mood[3] < style.double { 2 } else { 1 };
    held(!lying).take(count).fold(0, |mask, index| mask | 1 << index)
}

/// Tells are real but not certain: shown on most lies and some honest plays.
pub fn shows_tell(lying: bool, mood: &[u16; 6]) -> bool {
    mood[4] < if lying { 600 } else { 180 }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sees(hand: &[u8; 5]) -> Sees<'_> {
        Sees { animal: 2, hand, left: 0b11111, asset: 1, last_count: 0, claimed: 0, must_call: false, mood: [500; 6] }
    }

    #[test]
    fn opens_with_cards_it_holds() {
        let hand = [0, 1, 4, 2, 3];
        assert_eq!(decide(&sees(&hand)), Move::Play(0b00010));
        assert_eq!(decide(&Sees { left: 0b11001, ..sees(&hand) }), Move::Play(0b00001));
    }

    #[test]
    fn calls_when_it_has_to_or_when_the_claim_is_impossible() {
        let hand = [1, 1, 1, 1, 4];
        assert_eq!(decide(&Sees { last_count: 1, claimed: 1, must_call: true, ..sees(&hand) }), Move::Call);
        assert_eq!(decide(&Sees { last_count: 2, claimed: 6, ..sees(&hand) }), Move::Call);
    }
}
