//! On the private rollup: lock the secrets, ask for one random draw, and start the clock.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use ephemeral_rollups_sdk::access_control::instructions::CreateEphemeralPermissionCpi;
use ephemeral_rollups_sdk::access_control::structs::{
    EphemeralMembersArgs, Member, PERMISSION_SEED, TX_BALANCES_FLAG, TX_LOGS_FLAG, TX_MESSAGE_FLAG,
};
use ephemeral_rollups_sdk::anchor::{vrf, vrf_callback};
use ephemeral_rollups_sdk::consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID};
use ephemeral_rollups_sdk::vrf::instructions::{create_request_scoped_randomness_ix, RequestRandomnessParams};
use ephemeral_rollups_sdk::vrf::types::SerializableAccountMeta;
use magicblock_magic_program_api::args::ScheduleTaskArgs;

use super::crank_ix;
use super::turns::{read_feeds, FEEDS};
use crate::errors::GameError;
use crate::logic::rules;
use crate::state::*;

/// MagicBlock's randomness queue on the rollup. Fixed, so nobody can bring their own dice.
const QUEUE: Pubkey = pubkey!("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc");
const TICK_MILLIS: i64 = 500;
/// Fifteen minutes. A game rarely passes five.
const TICKS: i64 = 1800;

pub fn start<'info>(ctx: Context<'info, Start<'info>>, salt: [u8; 32], callback: Vec<u8>) -> Result<()> {
    require!(ctx.accounts.table.phase == SEATED, GameError::NotReady);
    lock(&ctx)?;
    ctx.accounts.sealed.salt = salt;
    if let Some(prices) = read_feeds(ctx.remaining_accounts)? {
        ctx.accounts.table.prices = prices;
    }
    ctx.accounts.table.phase = SHUFFLING;
    request(&ctx, callback)?;
    schedule(&ctx)
}

pub fn shuffled(ctx: Context<Shuffled>, randomness: [u8; 32]) -> Result<()> {
    require!(ctx.accounts.table.phase == SHUFFLING, GameError::NotReady);
    let now = Clock::get()?.unix_timestamp;
    rules::shuffle(&mut ctx.accounts.table, &mut ctx.accounts.sealed, randomness, now);
    Ok(())
}

/// The table is public, the hand is its owner's, and the sealed account has no reader at all.
fn lock(ctx: &Context<Start>) -> Result<()> {
    let table = ctx.accounts.table.key();
    let host = ctx.accounts.table.host;
    let nonce = ctx.accounts.table.nonce.to_le_bytes();
    let reader = |pubkey| Member { flags: TX_LOGS_FLAG | TX_MESSAGE_FLAG | TX_BALANCES_FLAG, pubkey };
    let mut readers = vec![reader(host)];
    if ctx.accounts.table.player != host {
        readers.push(reader(ctx.accounts.table.player));
    }
    let (a, b, c) = (&ctx.accounts.table, &ctx.accounts.hand, &ctx.accounts.sealed);
    let table_seeds: &[&[u8]] = &[TABLE_SEED, host.as_ref(), &nonce, &[ctx.bumps.table]];
    permit(ctx, a.to_account_info(), &ctx.accounts.table_permission, table_seeds, false, vec![])?;
    let hand_seeds: &[&[u8]] = &[HAND_SEED, table.as_ref(), &[ctx.bumps.hand]];
    permit(ctx, b.to_account_info(), &ctx.accounts.hand_permission, hand_seeds, true, readers)?;
    let sealed_seeds: &[&[u8]] = &[SEALED_SEED, table.as_ref(), &[ctx.bumps.sealed]];
    permit(ctx, c.to_account_info(), &ctx.accounts.sealed_permission, sealed_seeds, true, vec![])
}

fn permit<'info>(
    ctx: &Context<Start<'info>>,
    account: AccountInfo<'info>,
    permission: &UncheckedAccount<'info>,
    seeds: &[&[u8]],
    is_private: bool,
    members: Vec<Member>,
) -> Result<()> {
    CreateEphemeralPermissionCpi {
        payer: account.clone(),
        permissioned_account: account,
        permission: permission.to_account_info(),
        vault: ctx.accounts.ephemeral_vault.to_account_info(),
        magic_program: ctx.accounts.magic_program.to_account_info(),
        permission_program: ctx.accounts.permission_program.to_account_info(),
        args: EphemeralMembersArgs { is_private, members },
    }
    .invoke_signed(&[seeds])?;
    Ok(())
}

fn request(ctx: &Context<Start>, callback: Vec<u8>) -> Result<()> {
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
fn schedule<'info>(ctx: &Context<'info, Start<'info>>) -> Result<()> {
    let mut metas = vec![
        AccountMeta::new(ctx.accounts.table.key(), false),
        AccountMeta::new(ctx.accounts.hand.key(), false),
        AccountMeta::new(ctx.accounts.sealed.key(), false),
    ];
    metas.extend(FEEDS.iter().map(|feed| AccountMeta::new_readonly(*feed, false)));
    let tick = Instruction {
        program_id: crate::ID,
        accounts: metas,
        data: anchor_lang::InstructionData::data(&crate::instruction::Tick {}),
    };
    let payer = ctx.accounts.player.to_account_info();
    let mut used = vec![
        payer.clone(),
        ctx.accounts.table.to_account_info(),
        ctx.accounts.hand.to_account_info(),
        ctx.accounts.sealed.to_account_info(),
    ];
    used.extend(ctx.remaining_accounts.iter().cloned());
    let mut id = [0u8; 8];
    id.copy_from_slice(&ctx.accounts.table.key().to_bytes()[..8]);
    let args = ScheduleTaskArgs {
        task_id: i64::from_le_bytes(id) & i64::MAX,
        execution_interval_millis: TICK_MILLIS,
        iterations: TICKS,
        instructions: vec![tick],
    };
    crank_ix::schedule(payer, ctx.accounts.magic_program.to_account_info(), &used, args)
}

#[vrf]
#[derive(Accounts)]
pub struct Start<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(mut, has_one = player, seeds = [TABLE_SEED, table.host.as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [HAND_SEED, table.key().as_ref()], bump)]
    pub hand: Box<Account<'info, Hand>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
    /// CHECK: Created by the permission program at this address.
    #[account(mut, seeds = [PERMISSION_SEED, table.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub table_permission: UncheckedAccount<'info>,
    /// CHECK: Created by the permission program at this address.
    #[account(mut, seeds = [PERMISSION_SEED, hand.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub hand_permission: UncheckedAccount<'info>,
    /// CHECK: Created by the permission program at this address.
    #[account(mut, seeds = [PERMISSION_SEED, sealed.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub sealed_permission: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(mut, address = QUEUE)]
    pub oracle_queue: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(address = PERMISSION_PROGRAM_ID)]
    pub permission_program: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub ephemeral_vault: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
}

#[vrf_callback]
#[derive(Accounts)]
pub struct Shuffled<'info> {
    #[account(mut, seeds = [TABLE_SEED, table.host.as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
}
