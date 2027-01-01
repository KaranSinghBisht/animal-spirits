//! On the private rollup: your moves, and the tick that plays everyone else's.

use anchor_lang::prelude::*;

use crate::errors::GameError;
use crate::logic::rules;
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
    let seat = accounts.seat()?;
    rules::play(&mut accounts.table, &mut accounts.sealed, seat, cards, now)?;
    rules::moved(&mut accounts.table, seat);
    show(&accounts.table, &accounts.sealed, &mut accounts.hand);
    Ok(())
}

pub fn call(ctx: Context<Act>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let seat = ctx.accounts.seat()?;
    rules::call(&mut ctx.accounts.table, seat, now)?;
    rules::moved(&mut ctx.accounts.table, seat);
    Ok(())
}

/// For somebody who missed their turns: the table waits for them again.
pub fn back(ctx: Context<Act>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let seat = ctx.accounts.seat()?;
    rules::back(&mut ctx.accounts.table, seat, now);
    Ok(())
}

/// The crank calls this twice a second. So may anyone, if the crank ever stalls.
/// Remaining accounts: the four price feeds, then the hand of every person at the table.
pub fn tick<'info>(ctx: Context<'info, Tick<'info>>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = ctx.accounts;
    let feed = if accounts.table.phase == DEALING { read_feeds(ctx.remaining_accounts)? } else { None };
    if rules::step(&mut accounts.table, &mut accounts.sealed, now, feed)? {
        show_everyone(&accounts.table, &accounts.sealed, ctx.remaining_accounts.get(FEEDS.len()..).unwrap_or_default())?;
    }
    Ok(())
}

/// Every person's hand has to be there. Otherwise whoever ticks could keep somebody from seeing their cards.
fn show_everyone<'info>(table: &Account<'info, Table>, sealed: &Sealed, hands: &'info [AccountInfo<'info>]) -> Result<()> {
    let mut shown = [false; SEATS];
    for info in hands {
        let mut hand = Account::<Hand>::try_from(info)?;
        require_keys_eq!(hand.table, table.key(), GameError::BadAccount);
        show(table, sealed, &mut hand);
        shown[usize::from(hand.seat)] = true;
        hand.exit(&crate::ID)?;
    }
    require!((0..SEATS).all(|seat| shown[seat] || !table.is_person(seat)), GameError::BadAccount);
    Ok(())
}

/// Copies one seat's cards, and only those, into the account their owner can read. Someone who is out sees none,
/// or they could tell a friend which five cards nobody holds.
fn show(table: &Table, sealed: &Sealed, hand: &mut Hand) {
    let seat = usize::from(hand.seat);
    hand.round = table.round;
    hand.left = sealed.left[seat];
    hand.cards = if table.alive[seat] { sealed.hands[seat] } else { [NONE; HAND_SIZE] };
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
    #[account(mut, seeds = [TABLE_SEED, table.people[0].as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
    #[account(mut, seeds = [HAND_SEED, table.key().as_ref(), &[hand.seat]], bump)]
    pub hand: Box<Account<'info, Hand>>,
}

impl Act<'_> {
    /// The signer's seat. The hand they brought must be their own.
    fn seat(&self) -> Result<u8> {
        let seat = self.table.seat_of(&self.player.key()).ok_or(GameError::NotSeated)?;
        require!(usize::from(self.hand.seat) == seat, GameError::BadAccount);
        Ok(self.hand.seat)
    }
}

#[derive(Accounts)]
pub struct Tick<'info> {
    #[account(mut, seeds = [TABLE_SEED, table.people[0].as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
}
