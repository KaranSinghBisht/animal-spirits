//! Four accounts: Table (public), Hand (one person's cards), Sealed (nobody may read it), Vault (stays on Solana).

use anchor_lang::prelude::*;

pub const TABLE_SEED: &[u8] = b"table";
pub const HAND_SEED: &[u8] = b"hand";
pub const SEALED_SEED: &[u8] = b"sealed";
pub const VAULT_SEED: &[u8] = b"vault";

pub const SEATS: usize = 4;
pub const HAND_SIZE: usize = 5;
pub const EVENTS: usize = 24;
/// Empty seat, card or index.
pub const NONE: u8 = u8::MAX;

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
    /// The person in seat 0. Seats 1 to 3 are house animals.
    pub host: Pubkey,
    /// The key that signs the host's moves on the rollup.
    pub player: Pubkey,
    pub nonce: u64,
    pub bump: u8,
    pub phase: u8,
    pub animals: [u8; SEATS],
    pub alive: [bool; SEATS],
    /// Cards each seat still holds this round.
    pub cards: [u8; SEATS],
    /// Phones each seat has answered.
    pub calls: [u8; SEATS],
    /// 1 for the first seat out, 2 for the second, 0 while still sitting.
    pub out: [u8; SEATS],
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
    pub settled: bool,
    /// Unix time before which the table waits, or by which the host must move.
    pub next_at: i64,
    pub prices: [i64; 4],
    /// Price change since the last round, in millionths.
    pub moves: [i32; 4],
    /// sha256 of the seed, published before the first card.
    pub commitment: [u8; 32],
    /// Zero until the game is over, then published so anyone can re-deal it.
    pub vrf: [u8; 32],
    pub salt: [u8; 32],
    pub event_count: u32,
    pub events: [Event; EVENTS],
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Hand {
    pub table: Pubkey,
    pub owner: Pubkey,
    pub round: u8,
    pub cards: [u8; HAND_SIZE],
    /// Bit i is set while card i is still in the hand.
    pub left: u8,
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Sealed {
    pub table: Pubkey,
    pub salt: [u8; 32],
    pub vrf: [u8; 32],
    pub seed: [u8; 32],
    pub hands: [[u8; HAND_SIZE]; SEATS],
    pub left: [u8; SEATS],
    pub last_cards: [u8; 2],
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Vault {
    pub admin: Pubkey,
    pub bump: u8,
    /// SOL, BTC, ETH, gold, cash.
    pub cards: [Pubkey; 5],
    /// Bear, bull, swan, crab.
    pub hats: [Pubkey; 4],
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
}
