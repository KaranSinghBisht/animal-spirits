//! Animal Spirits: four animals bluff with five tokens each. One of them is you.
//! `logic` holds the rules as plain Rust. Instructions check accounts and call it.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::ephemeral;

pub mod errors;
pub mod instructions;
pub mod logic;
pub mod state;

use instructions::finish::*;
use instructions::setup::*;
use instructions::sit::*;
use instructions::start::*;
use instructions::turns::*;
use state::SEATS;

declare_id!("8pJVVXbHnxquN9tp65V9uCpAo51MZstxq6cvT113fmEe");

#[ephemeral]
#[program]
pub mod animal_spirits {
    use super::*;

    /// Once, by the deployer: which nine tokens this bar uses.
    pub fn open_bar(ctx: Context<OpenBar>, cards: [Pubkey; 5], hats: [Pubkey; 4]) -> Result<()> {
        instructions::setup::open_bar(ctx, cards, hats)
    }

    /// The house animals' stake, minted into the vault.
    pub fn stock(ctx: Context<Stock>, asset: u8, sets: u64) -> Result<()> {
        instructions::setup::stock(ctx, asset, sets)
    }

    /// Solana. Three free buy-ins for someone new.
    pub fn starter<'info>(ctx: Context<'info, Starter<'info>>) -> Result<()> {
        instructions::sit::starter(ctx)
    }

    /// Solana. One card of each asset goes into the vault, and a table opens.
    pub fn sit<'info>(ctx: Context<'info, Sit<'info>>, nonce: u64, animals: [u8; SEATS], player: Pubkey) -> Result<()> {
        instructions::sit::sit(ctx, nonce, animals, player)
    }

    /// Solana. Delegates the table, the hand and the sealed account to the private rollup.
    pub fn hand_over(ctx: Context<HandOver>, nonce: u64) -> Result<()> {
        instructions::sit::hand_over(ctx, nonce)
    }

    /// Rollup. Locks the secrets, asks for randomness, starts the crank.
    pub fn start<'info>(ctx: Context<'info, Start<'info>>, salt: [u8; 32]) -> Result<()> {
        instructions::start::start(ctx, salt, instruction::Shuffled::DISCRIMINATOR.to_vec())
    }

    /// Rollup. The randomness arrives.
    pub fn shuffled(ctx: Context<Shuffled>, randomness: [u8; 32]) -> Result<()> {
        instructions::start::shuffled(ctx, randomness)
    }

    /// Rollup. Puts one or two of your cards face down. `cards` is a bit mask of positions in your hand.
    pub fn play(ctx: Context<Act>, cards: u8) -> Result<()> {
        instructions::turns::play(ctx, cards)
    }

    /// Rollup. Calls the last player a liar.
    pub fn call(ctx: Context<Act>) -> Result<()> {
        instructions::turns::call(ctx)
    }

    /// Rollup. Moves the table on: deals, house animals, phones, and a host who took too long.
    pub fn tick<'info>(ctx: Context<'info, Tick<'info>>) -> Result<()> {
        instructions::turns::tick(ctx)
    }

    /// Rollup. Commits the finished game to Solana.
    pub fn close_table(ctx: Context<CloseTable>) -> Result<()> {
        instructions::finish::close_table(ctx)
    }

    /// Solana. The vault pays the winner, and every animal you outlasted leaves you its hat.
    pub fn settle<'info>(ctx: Context<'info, Settle<'info>>) -> Result<()> {
        instructions::finish::settle(ctx)
    }
}
