//! Five accounts. Table is public, Hand is one person's cards, and nobody may read Sealed. These three exist only on the
//! rollup and are gone when the table is cleared. Regular is one person's trophies. Bar pays everyone's deposit.

use anchor_lang::prelude::*;

pub const BAR_SEED: &[u8] = b"bar";
pub const TABLE_SEED: &[u8] = b"table";
pub const HAND_SEED: &[u8] = b"hand";
pub const SEALED_SEED: &[u8] = b"sealed";
pub const REGULAR_SEED: &[u8] = b"regular";

pub const SEATS: usize = 4;
pub const HAND_SIZE: usize = 5;
pub const CODE_SIZE: usize = 8;
pub const EVENTS: usize = 24;
/// Empty seat, card or index.
pub const NONE: u8 = u8::MAX;
/// Sits where a house animal plays for itself.
pub const HOUSE: Pubkey = Pubkey::new_from_array([0; 32]);

/// `Table.phase`
pub const SEATED: u8 = 0;
pub const SHUFFLING: u8 = 1;
pub const DEALING: u8 = 2;
pub const TURN: u8 = 3;
pub const PHONE: u8 = 4;
pub const OVER: u8 = 5;
pub const CALLED: u8 = 6;

/// `Event.kind`
pub const EV_DEAL: u8 = 1;
pub const EV_PLAY: u8 = 2;
pub const EV_CALL: u8 = 3;
pub const EV_FLIP: u8 = 4;
pub const EV_RING: u8 = 5;
pub const EV_ANSWER: u8 = 6;
pub const EV_WIN: u8 = 7;

/// One line of the table's public story. The browser plays them back in order.
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Default, Debug, PartialEq, Eq)]
pub struct Event {
    pub kind: u8,
    pub seat: u8,
    pub a: u8,
    pub b: u8,
    pub c: u8,
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Table {
    /// Whoever plays each animal, or HOUSE. Seat 0 opened the table.
    pub people: [Pubkey; SEATS],
    pub nonce: u64,
    pub opened_at: i64,
    pub phase: u8,
    pub animals: [u8; SEATS],
    pub alive: [bool; SEATS],
    /// Cards each seat still holds this round.
    pub cards: [u8; SEATS],
    /// Phones each seat has answered.
    pub calls: [u8; SEATS],
    /// 1 for the first seat out, 2 for the second, 0 while still sitting.
    pub out: [u8; SEATS],
    /// Turns each person has let run out in a row.
    pub missed: [u8; SEATS],
    /// Who has picked up their hats.
    pub collected: [bool; SEATS],
    pub round: u8,
    pub asset: u8,
    pub turn: u8,
    pub start: u8,
    pub last_seat: u8,
    pub last_count: u8,
    /// Cards claimed as the called asset so far this round.
    pub claimed: u8,
    /// Who must answer the phone.
    pub ringing: u8,
    pub winner: u8,
    /// Unix time before which the table waits, or by which a person must move.
    pub next_at: i64,
    pub prices: [i64; 4],
    /// Price change since the last round, in millionths.
    pub moves: [i32; 4],
    /// sha256 of the seed, published before the first card.
    pub commitment: [u8; 32],
    /// Zero until the game is over, then published so anyone can re-deal it.
    pub vrf: [u8; 32],
    /// Each person's own random bytes, published with it.
    pub salts: [[u8; 32]; SEATS],
    pub event_count: u32,
    pub events: [Event; EVENTS],
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Hand {
    pub table: Pubkey,
    pub seat: u8,
    pub round: u8,
    pub cards: [u8; HAND_SIZE],
    /// Bit i is set while card i is still in the hand.
    pub left: u8,
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Sealed {
    pub table: Pubkey,
    /// Part of the link to this table. Anyone can list the tables, but only friends know this.
    pub code: [u8; CODE_SIZE],
    pub salts: [[u8; 32]; SEATS],
    pub vrf: [u8; 32],
    pub seed: [u8; 32],
    pub hands: [[u8; HAND_SIZE]; SEATS],
    pub left: [u8; SEATS],
    pub last_cards: [u8; 2],
}

/// One person's trophies.
#[account]
#[derive(InitSpace, Debug)]
pub struct Regular {
    pub owner: Pubkey,
    /// Bear, bull, swan, crab.
    pub hats: [u16; SEATS],
    pub games: u32,
    pub wins: u32,
}

/// Lent to the rollup once. Its lamports are the deposits of every open table, and come back when a table is cleared.
#[account]
#[derive(InitSpace, Debug)]
pub struct Bar {
    pub admin: Pubkey,
    pub games: u64,
}

impl Table {
    pub fn log(&mut self, kind: u8, seat: u8, a: u8, b: u8, c: u8) {
        let at = self.event_count as usize % EVENTS;
        self.events[at] = Event { kind, seat, a, b, c };
        self.event_count = self.event_count.wrapping_add(1);
    }

    pub fn alive_count(&self) -> usize {
        self.alive.iter().filter(|alive| **alive).count()
    }

    pub fn is_person(&self, seat: usize) -> bool {
        self.people[seat] != HOUSE
    }

    pub fn people_count(&self) -> usize {
        (0..SEATS).filter(|seat| self.is_person(*seat)).count()
    }

    /// Anybody still sitting who isn't a house animal.
    pub fn someone_plays(&self) -> bool {
        (0..SEATS).any(|seat| self.is_person(seat) && self.alive[seat])
    }

    pub fn seat_of(&self, key: &Pubkey) -> Option<usize> {
        self.people.iter().position(|person| person == key && person != &HOUSE)
    }
}
