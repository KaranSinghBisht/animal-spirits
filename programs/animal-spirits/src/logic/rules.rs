//! The table's state machine: deal, turns, a call, a phone, and the last animal sitting.

use anchor_lang::prelude::*;

use super::cards::{self, honest, HONEST};
use super::house::{decide, shows_tell, Move, Sees};
use super::prices;
use crate::errors::GameError;
use crate::state::*;

/// Seconds the table waits so people can follow. One second each once no person is left in the game.
const AFTER_DEAL: i64 = 5;
const AFTER_PLAY: i64 = 4;
const AFTER_CALL: i64 = 1;
const AFTER_FLIP: i64 = 8;
const AFTER_PHONE: i64 = 6;
const WATCHING: i64 = 1;
/// Seconds to move, on top of the pause: alone against the house, with friends waiting, and after leaving the table.
const ALONE_CLOCK: i64 = 60;
const FRIENDS_CLOCK: i64 = 30;
const GONE_CLOCK: i64 = 2;
/// Turns in a row someone may let run out before the table stops waiting for them. Moving in time wins the wait back.
const PATIENCE: u8 = 2;

pub fn shuffle(table: &mut Table, sealed: &mut Sealed, vrf: [u8; 32], now: i64) {
    sealed.vrf = vrf;
    sealed.seed = cards::seed(&vrf, &sealed.salts);
    table.commitment = cards::commitment(&sealed.seed);
    table.phase = DEALING;
    table.next_at = now;
}

/// One step of the clock. Anyone may call it; it does nothing until the table is due.
pub fn step(table: &mut Table, sealed: &mut Sealed, now: i64, feed: Option<[i64; 4]>) -> Result<bool> {
    if now < table.next_at {
        return Ok(false);
    }
    match table.phase {
        DEALING => deal(table, sealed, now, feed),
        TURN if table.is_person(usize::from(table.turn)) => ran_out(table, sealed, now)?,
        TURN => house_turn(table, sealed, now)?,
        CALLED => flip(table, sealed, now),
        PHONE => answer(table, sealed, now),
        _ => return Ok(false),
    }
    Ok(true)
}

fn deal(table: &mut Table, sealed: &mut Sealed, now: i64, feed: Option<[i64; 4]>) {
    table.round += 1;
    let last = if table.round == 1 { NONE } else { table.asset };
    table.moves = feed.map_or([0; 4], |now| prices::moves(&table.prices, &now));
    if let Some(feed) = feed {
        table.prices = feed;
    }
    table.asset = prices::called(&table.moves, last, &sealed.seed, table.round);
    sealed.hands = cards::hands(&sealed.seed, table.round);
    for seat in 0..SEATS {
        let alive = table.alive[seat];
        sealed.left[seat] = if alive { 0b11111 } else { 0 };
        table.cards[seat] = if alive { HAND_SIZE as u8 } else { 0 };
    }
    sealed.last_cards = [NONE; 2];
    table.last_seat = NONE;
    table.last_count = 0;
    table.claimed = 0;
    table.ringing = NONE;
    table.phase = TURN;
    table.turn = table.start;
    table.log(EV_DEAL, table.start, table.asset, table.round, 0);
    wait(table, now, AFTER_DEAL);
}

/// Sets the clock: a person gets time to think, the house a few seconds, and nobody waits for spectators.
fn wait(table: &mut Table, now: i64, pause: i64) {
    let pause = if table.someone_plays() { pause } else { WATCHING };
    let seat = usize::from(table.turn);
    let clock = if table.phase == TURN && table.is_person(seat) { thinking_time(table, seat) } else { 0 };
    table.next_at = now + pause + clock;
}

fn thinking_time(table: &Table, seat: usize) -> i64 {
    if table.missed[seat] >= PATIENCE {
        GONE_CLOCK
    } else if table.people_count() > 1 {
        FRIENDS_CLOCK
    } else {
        ALONE_CLOCK
    }
}

fn after(table: &Table, seat: u8, wants_cards: bool) -> Option<u8> {
    (1..SEATS as u8)
        .map(|step| (seat + step) % SEATS as u8)
        .find(|next| table.alive[usize::from(*next)] && (!wants_cards || table.cards[usize::from(*next)] > 0))
}

/// Nobody but the last player has cards left to play, so the claim has to be settled.
pub fn must_call(table: &Table) -> bool {
    if table.last_seat == NONE {
        return false;
    }
    let me = usize::from(table.turn);
    table.cards[me] == 0 || (0..SEATS).all(|seat| seat == me || table.cards[seat] == 0)
}

pub fn play(table: &mut Table, sealed: &mut Sealed, seat: u8, mask: u8, now: i64) -> Result<()> {
    ready(table, seat)?;
    require!(!must_call(table), GameError::MustCall);
    let index = usize::from(seat);
    let count = mask.count_ones() as u8;
    require!((1..=2).contains(&count) && mask & !sealed.left[index] == 0, GameError::BadCards);
    sealed.last_cards = [NONE; 2];
    let chosen = (0..HAND_SIZE).filter(|card| mask >> card & 1 == 1);
    for (slot, card) in chosen.enumerate() {
        sealed.last_cards[slot] = sealed.hands[index][card];
    }
    sealed.left[index] &= !mask;
    table.cards[index] -= count;
    table.last_seat = seat;
    table.last_count = count;
    table.claimed += count;
    let person = table.is_person(index);
    let tell = !person && {
        let mood = cards::mood(&sealed.seed, table.round, table.claimed);
        shows_tell(is_lie(table, sealed), &mood)
    };
    // A house animal picks by place, so its places would hint at what it still holds. A person's cards lie as they were dealt.
    let places = if person { mask } else { 0 };
    table.log(EV_PLAY, seat, count, places, u8::from(tell));
    table.turn = after(table, seat, true).or_else(|| after(table, seat, false)).ok_or(GameError::NotReady)?;
    wait(table, now, AFTER_PLAY);
    Ok(())
}

/// A call is final before any card turns over. If both happened at once, a cheat could wrap the call in a transaction
/// that cancels itself when the call turns out wrong, and learn who is lying for free.
pub fn call(table: &mut Table, seat: u8, now: i64) -> Result<()> {
    ready(table, seat)?;
    require!(table.last_seat != NONE, GameError::NothingToCall);
    table.log(EV_CALL, seat, table.last_seat, 0, 0);
    table.phase = CALLED;
    wait(table, now, AFTER_CALL);
    Ok(())
}

/// The next tick turns the cards over. `turn` is still the seat that called.
fn flip(table: &mut Table, sealed: &Sealed, now: i64) {
    let lie = is_lie(table, sealed);
    table.log(EV_FLIP, table.last_seat, sealed.last_cards[0], sealed.last_cards[1], u8::from(lie));
    table.ringing = if lie { table.last_seat } else { table.turn };
    let odds = cards::PHONE_CALLS - table.calls[usize::from(table.ringing)];
    table.log(EV_RING, table.ringing, odds, 0, 0);
    table.phase = PHONE;
    wait(table, now, AFTER_FLIP);
}

fn ready(table: &Table, seat: u8) -> Result<()> {
    require!(table.phase == TURN && table.turn == seat, GameError::NotYourTurn);
    Ok(())
}

fn is_lie(table: &Table, sealed: &Sealed) -> bool {
    sealed.last_cards.iter().any(|card| *card != NONE && !honest(*card, table.asset))
}

fn house_turn(table: &mut Table, sealed: &mut Sealed, now: i64) -> Result<()> {
    let seat = table.turn;
    let index = usize::from(seat);
    let choice = decide(&Sees {
        animal: table.animals[index],
        hand: &sealed.hands[index],
        left: sealed.left[index],
        asset: table.asset,
        last_count: table.last_count,
        claimed: table.claimed,
        must_call: must_call(table),
        mood: cards::mood(&sealed.seed, table.round, 100 + HONEST + table.claimed),
    });
    match choice {
        Move::Call => call(table, seat, now),
        Move::Play(mask) => play(table, sealed, seat, mask, now),
    }
}

/// Somebody didn't move in time: play their first card, or call if they have to.
fn ran_out(table: &mut Table, sealed: &mut Sealed, now: i64) -> Result<()> {
    let seat = table.turn;
    let index = usize::from(seat);
    table.missed[index] = table.missed[index].saturating_add(1);
    if must_call(table) {
        return call(table, seat, now);
    }
    let left = sealed.left[index];
    play(table, sealed, seat, left & left.wrapping_neg(), now)
}

/// A person moved for themselves, so the table waits for them again.
pub fn moved(table: &mut Table, seat: u8) {
    table.missed[usize::from(seat)] = 0;
}

/// Somebody the table had stopped waiting for is here again. If it's their turn, they get their full time for it.
/// Does nothing for anyone else, so nobody can use it to hold up the table.
pub fn back(table: &mut Table, seat: u8, now: i64) {
    let index = usize::from(seat);
    if table.missed[index] < PATIENCE {
        return;
    }
    table.missed[index] = 0;
    if table.phase == TURN && table.turn == seat {
        table.next_at = now + thinking_time(table, index);
    }
}

fn answer(table: &mut Table, sealed: &mut Sealed, now: i64) {
    let seat = table.ringing;
    let index = usize::from(seat);
    table.calls[index] += 1;
    let margin_call = table.calls[index] == cards::fatal_call(&sealed.seed, seat);
    table.log(EV_ANSWER, seat, u8::from(margin_call), table.calls[index], 0);
    table.start = seat;
    table.phase = DEALING;
    if margin_call {
        table.alive[index] = false;
        table.out[index] = (SEATS - table.alive_count()) as u8;
        table.cards[index] = 0;
        table.start = after(table, seat, false).unwrap_or(seat);
    }
    table.ringing = NONE;
    if table.alive_count() == 1 {
        finish(table, sealed);
    }
    wait(table, now, AFTER_PHONE);
}

fn finish(table: &mut Table, sealed: &Sealed) {
    table.winner = table.start;
    table.phase = OVER;
    table.vrf = sealed.vrf;
    table.salts = sealed.salts;
    table.log(EV_WIN, table.winner, 0, 0, 0);
}
