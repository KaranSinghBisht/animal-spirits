//! On the private rollup: whoever opened the table asks for one random draw and starts the clock.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use ephemeral_rollups_sdk::anchor::{vrf, vrf_callback};
use ephemeral_rollups_sdk::consts::MAGIC_PROGRAM_ID;
use ephemeral_rollups_sdk::vrf::instructions::{create_request_scoped_randomness_ix, RequestRandomnessParams};
use ephemeral_rollups_sdk::vrf::types::SerializableAccountMeta;

use super::crank_ix;
use super::turns::{read_feeds, FEEDS};
use crate::errors::GameError;
use crate::logic::rules;
use crate::state::*;

/// MagicBlock's randomness queue on the rollup. Fixed, so nobody can bring their own dice.
const QUEUE: Pubkey = pubkey!("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc");
const TICK_MILLIS: i64 = 500;
/// Forty minutes. Alone against the house a game rarely passes five.
const TICKS: i64 = 4800;

/// Remaining accounts: the four price feeds, then the hand of every person at the table, in seat order.
pub fn deal<'info>(ctx: Context<'info, Deal<'info>>, callback: Vec<u8>) -> Result<()> {
    let table = &ctx.accounts.table;
    require!(table.phase == SEATED, GameError::NotReady);
    require_keys_eq!(table.people[0], ctx.accounts.player.key(), GameError::NotYourTable);
    // The clock can only write to hands it was given now, so it has to be given the right ones.
    require!(ctx.remaining_accounts.len() == FEEDS.len() + table.people_count(), GameError::BadAccount);
    let people = (0..SEATS).filter(|seat| table.is_person(*seat));
    for (seat, hand) in people.zip(&ctx.remaining_accounts[FEEDS.len()..]) {
        let (expected, _) = Pubkey::find_program_address(&[HAND_SEED, table.key().as_ref(), &[seat as u8]], &crate::ID);
        require_keys_eq!(*hand.key, expected, GameError::BadAccount);
    }
    if let Some(prices) = read_feeds(ctx.remaining_accounts)? {
        ctx.accounts.table.prices = prices;
    }
    ctx.accounts.table.phase = SHUFFLING;
    ctx.accounts.table.next_at = Clock::get()?.unix_timestamp;
    request(&ctx, callback)?;
    schedule(&ctx)
}

pub fn shuffled(ctx: Context<Shuffled>, randomness: [u8; 32]) -> Result<()> {
    require!(ctx.accounts.table.phase == SHUFFLING, GameError::NotReady);
    let now = Clock::get()?.unix_timestamp;
    rules::shuffle(&mut ctx.accounts.table, &mut ctx.accounts.sealed, randomness, now);
    Ok(())
}

fn request(ctx: &Context<Deal>, callback: Vec<u8>) -> Result<()> {
    let writable = |pubkey| SerializableAccountMeta { pubkey, is_signer: false, is_writable: true };
    let ix = create_request_scoped_randomness_ix(RequestRandomnessParams {
        payer: ctx.accounts.player.key(),
        oracle_queue: ctx.accounts.oracle_queue.key(),
        callback_program_id: crate::ID,
        callback_discriminator: callback,
        caller_seed: ctx.accounts.table.key().to_bytes(),
        accounts_metas: Some(vec![writable(ctx.accounts.table.key()), writable(ctx.accounts.sealed.key())]),
        ..Default::default()
    });
    ctx.accounts.invoke_signed_vrf(&ctx.accounts.player.to_account_info(), &ix)?;
    Ok(())
}

/// The crank ticks the table twice a second. It is the only clock the game has.
fn schedule<'info>(ctx: &Context<'info, Deal<'info>>) -> Result<()> {
    let (feeds, hands) = ctx.remaining_accounts.split_at(FEEDS.len());
    let mut metas = vec![AccountMeta::new(ctx.accounts.table.key(), false), AccountMeta::new(ctx.accounts.sealed.key(), false)];
    metas.extend(feeds.iter().map(|feed| AccountMeta::new_readonly(*feed.key, false)));
    metas.extend(hands.iter().map(|hand| AccountMeta::new(*hand.key, false)));
    let tick = Instruction { program_id: crate::ID, accounts: metas, data: anchor_lang::InstructionData::data(&crate::instruction::Tick {}) };
    let payer = ctx.accounts.player.to_account_info();
    let mut used = vec![payer.clone(), ctx.accounts.table.to_account_info(), ctx.accounts.sealed.to_account_info()];
    used.extend(ctx.remaining_accounts.iter().cloned());
    let clock = crank_ix::Clockwork { id: crank_ix::task_id(&ctx.accounts.table.key(), 0), every_millis: TICK_MILLIS, times: TICKS };
    crank_ix::schedule(payer, ctx.accounts.magic_program.to_account_info(), &used, clock, tick)
}

#[vrf]
#[derive(Accounts)]
pub struct Deal<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(mut, seeds = [TABLE_SEED, table.people[0].as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
    /// CHECK: Checked by address.
    #[account(mut, address = QUEUE)]
    pub oracle_queue: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
}

#[vrf_callback]
#[derive(Accounts)]
pub struct Shuffled<'info> {
    #[account(mut, seeds = [TABLE_SEED, table.people[0].as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
}
