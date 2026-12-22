//! On the private rollup: your moves, and the tick that plays everyone else's.

use anchor_lang::prelude::*;

use crate::errors::GameError;
use crate::logic::rules::{self, HOST};
use crate::state::*;

/// MagicBlock's on-rollup Pyth prices: SOL, BTC, ETH and gold against the dollar.
pub const FEEDS: [Pubkey; 4] = [
    pubkey!("ENYwebBThHzmzwPLAQvCucUTsjyfBSZdD9ViXksS4jPu"),
    pubkey!("71wtTRDY8Gxgw56bXFt2oc6qeAbTxzStdNiC425Z51sr"),
    pubkey!("5vaYr1hpv8yrSpu8w3K95x22byYxUJCCNCSYJtqVWPvG"),
    pubkey!("9Eko45pM9kMQpz9N5d6Rcki8FMKUeyFb1tWhvixhBHBn"),
];
const FEED_PROGRAM: Pubkey = pubkey!("PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd");
const PRICE_AT: usize = 73;

pub fn play(ctx: Context<Act>, cards: u8) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    rules::play(&mut accounts.table, &mut accounts.sealed, HOST as u8, cards, now)?;
    show(&accounts.table, &accounts.sealed, &mut accounts.hand);
    Ok(())
}

pub fn call(ctx: Context<Act>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    rules::call(&mut ctx.accounts.table, HOST as u8, now)
}

/// The crank calls this twice a second. So may anyone, if the crank ever stalls.
pub fn tick<'info>(ctx: Context<'info, Tick<'info>>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    let feed = if accounts.table.phase == DEALING { read_feeds(ctx.remaining_accounts)? } else { None };
    if rules::step(&mut accounts.table, &mut accounts.sealed, now, feed)? {
        show(&accounts.table, &accounts.sealed, &mut accounts.hand);
    }
    Ok(())
}

/// Copies seat 0's cards, and only those, into the account their owner can read.
fn show(table: &Table, sealed: &Sealed, hand: &mut Hand) {
    hand.round = table.round;
    hand.left = sealed.left[HOST];
    hand.cards = sealed.hands[HOST];
}

/// The four feeds must be passed. None if one of them holds no price; the seed then picks the asset.
pub fn read_feeds(accounts: &[AccountInfo]) -> Result<Option<[i64; 4]>> {
    require!(accounts.len() >= FEEDS.len(), GameError::BadAccount);
    let mut prices = [0i64; 4];
    for (index, feed) in FEEDS.iter().enumerate() {
        let account = &accounts[index];
        require_keys_eq!(*account.key, *feed, GameError::BadAccount);
        if *account.owner != FEED_PROGRAM {
            return Ok(None);
        }
        let data = account.try_borrow_data()?;
        let Some(bytes) = data.get(PRICE_AT..PRICE_AT + 8) else { return Ok(None) };
        let mut price = [0u8; 8];
        price.copy_from_slice(bytes);
        prices[index] = i64::from_le_bytes(price);
    }
    Ok(Some(prices))
}

#[derive(Accounts)]
pub struct Act<'info> {
    pub player: Signer<'info>,
    #[account(mut, has_one = player, seeds = [TABLE_SEED, table.host.as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [HAND_SEED, table.key().as_ref()], bump)]
    pub hand: Box<Account<'info, Hand>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
}

#[derive(Accounts)]
pub struct Tick<'info> {
    #[account(mut, seeds = [TABLE_SEED, table.host.as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [HAND_SEED, table.key().as_ref()], bump)]
    pub hand: Box<Account<'info, Hand>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
}
