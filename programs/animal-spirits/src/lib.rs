//! Animal Spirits: four animals bluff with five cards each. One of them is you, and your friends can play the others.
//! `logic` holds the rules as plain Rust. Instructions check accounts and call it.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::ephemeral;

pub mod errors;
pub mod instructions;
pub mod logic;
pub mod state;

use instructions::bar::*;
use instructions::clear::*;
use instructions::deal::*;
use instructions::sit::*;
use instructions::turns::*;
use state::{CODE_SIZE, SEATS};

declare_id!("8pJVVXbHnxquN9tp65V9uCpAo51MZstxq6cvT113fmEe");

#[ephemeral]
#[program]
pub mod animal_spirits {
    use super::*;

    /// Solana. Once, by whoever may upgrade the program: the account that pays every table's deposit.
    pub fn open_bar(ctx: Context<OpenBar>) -> Result<()> {
        instructions::bar::open_bar(ctx)
    }

    /// Solana. Lends the bar to the private rollup.
    pub fn lend_bar(ctx: Context<LendBar>) -> Result<()> {
        instructions::bar::lend_bar(ctx)
    }

    /// Rollup. The admin saves the bar to Solana and takes it back.
    pub fn bring_home(ctx: Context<BringHome>) -> Result<()> {
        instructions::bar::bring_home(ctx)
    }

    /// Solana. Closes a bar that came home, and returns its lamports to the admin.
    pub fn close_bar(ctx: Context<CloseBar>) -> Result<()> {
        instructions::bar::close_bar(ctx)
    }

    /// Rollup. A table for you and three animals. House animals play every seat nobody takes.
    pub fn open_table(ctx: Context<OpenTable>, nonce: u64, animals: [u8; SEATS], salt: [u8; 32], code: [u8; CODE_SIZE]) -> Result<()> {
        instructions::sit::open_table(ctx, nonce, animals, salt, code)
    }

    /// Rollup. Has the crank clear the table away once nobody needs it.
    pub fn keep_tidy<'info>(ctx: Context<'info, KeepTidy<'info>>) -> Result<()> {
        instructions::clear::keep_tidy(ctx)
    }

    /// Rollup. Play one of the animals at a friend's table.
    pub fn join(ctx: Context<Join>, seat: u8, salt: [u8; 32], code: [u8; CODE_SIZE]) -> Result<()> {
        instructions::sit::join(ctx, seat, salt, code)
    }

    /// Rollup. Asks for the randomness and starts the crank.
    pub fn deal<'info>(ctx: Context<'info, Deal<'info>>) -> Result<()> {
        instructions::deal::deal(ctx, instruction::Shuffled::DISCRIMINATOR.to_vec())
    }

    /// Rollup. The randomness arrives.
    pub fn shuffled(ctx: Context<Shuffled>, randomness: [u8; 32]) -> Result<()> {
        instructions::deal::shuffled(ctx, randomness)
    }

    /// Rollup. Puts one or two of your cards face down. `cards` is a bit mask of positions in your hand.
    pub fn play(ctx: Context<Act>, cards: u8) -> Result<()> {
        instructions::turns::play(ctx, cards)
    }

    /// Rollup. Calls the last player a liar.
    pub fn call(ctx: Context<Act>) -> Result<()> {
        instructions::turns::call(ctx)
    }

    /// Rollup. You were away, and the table had stopped waiting for you. Now it waits again.
    pub fn back(ctx: Context<Act>) -> Result<()> {
        instructions::turns::back(ctx)
    }

    /// Rollup. Moves the table on: deals, house animals, phones, and a person who took too long.
    pub fn tick<'info>(ctx: Context<'info, Tick<'info>>) -> Result<()> {
        instructions::turns::tick(ctx)
    }

    /// Rollup. A hat for every animal you outlasted.
    pub fn collect(ctx: Context<Collect>) -> Result<()> {
        instructions::clear::collect(ctx)
    }

    /// Rollup. Clears away a table nobody needs, and returns its deposits to the bar.
    pub fn clear<'info>(ctx: Context<'info, Clear<'info>>) -> Result<()> {
        instructions::clear::clear(ctx)
    }
}
