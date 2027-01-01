//! On the private rollup, after a game: pick up your hats, and clear tables nobody needs any more.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use ephemeral_rollups_sdk::access_control::structs::PERMISSION_SEED;
use ephemeral_rollups_sdk::consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID};

use super::crank_ix;
use super::deposit::Purse;
use crate::errors::GameError;
use crate::state::*;

/// Seconds a table may wait for friends.
const WAITING: i64 = 15 * 60;
/// Seconds it may then wait for its random draw, which normally takes one or two.
const DRAWING: i64 = 2 * 60;
/// Seconds a finished table stays, for anyone who hasn't picked up their hats.
const LINGER: i64 = 5 * 60;
/// Seconds after which a game that stopped moving is given up.
const STUCK: i64 = 30 * 60;
/// A record of someone's hats is kept for good. Records may not use up what tables need.
const FOR_TABLES: u64 = 25_000_000;
const CLEAR_MILLIS: i64 = 30_000;
/// An hour of looking, which outlasts the longest game plus its linger.
const CLEARS: i64 = 120;

/// Each person once: a hat for every animal they outlasted, and a win if they were the last one sitting.
pub fn collect(ctx: Context<Collect>) -> Result<()> {
    let player = ctx.accounts.player.key();
    let table = &mut ctx.accounts.table;
    require!(table.phase == OVER, GameError::NotReady);
    let seat = table.seat_of(&player).ok_or(GameError::NotSeated)?;
    require!(!table.collected[seat], GameError::NotReady);
    table.collected[seat] = true;

    let a = &ctx.accounts;
    if a.regular.data_is_empty() {
        require!(a.bar.to_account_info().lamports() > FOR_TABLES, GameError::BarFull);
        let purse = Purse {
            bar: a.bar.to_account_info(), bump: ctx.bumps.bar, vault: &a.ephemeral_vault,
            magic_program: &a.magic_program, permission_program: &a.permission_program,
        };
        let seeds: &[&[u8]] = &[REGULAR_SEED, player.as_ref(), &[ctx.bumps.regular]];
        let first = Regular { owner: player, hats: [0; SEATS], games: 0, wins: 0 };
        purse.open(&a.regular, seeds, 8 + Regular::INIT_SPACE, &first)?;
    }
    let mut data = a.regular.try_borrow_mut_data()?;
    let mut regular = Regular::try_deserialize(&mut &data[..])?;
    for rival in (0..SEATS).filter(|rival| outlasted(&a.table, seat, *rival)) {
        let hat = &mut regular.hats[usize::from(a.table.animals[rival])];
        *hat = hat.saturating_add(1);
    }
    regular.games = regular.games.saturating_add(1);
    regular.wins = regular.wins.saturating_add(u32::from(usize::from(a.table.winner) == seat));
    regular.try_serialize(&mut &mut data[..])
}

/// `out` holds the order in which seats left. Zero means still sitting.
fn outlasted(table: &Table, seat: usize, rival: usize) -> bool {
    let place = |seat: usize| if table.out[seat] == 0 { u8::MAX } else { table.out[seat] };
    place(rival) < place(seat)
}

/// Closes a table nobody needs. Its deposits go back to the bar. The crank asks every half minute, and anyone else may.
/// Remaining accounts: the hand of every person at the table, in seat order, each followed by its permission.
pub fn clear<'info>(ctx: Context<'info, Clear<'info>>) -> Result<()> {
    if ctx.accounts.table.data_is_empty() {
        return Ok(()); // Already cleared. The crank may still ask a few times.
    }
    let table = Box::new(Table::try_deserialize(&mut &ctx.accounts.table.try_borrow_data()?[..])?);
    if !finished_with(&table, Clock::get()?.unix_timestamp) {
        return Ok(());
    }
    require!(ctx.remaining_accounts.len() == table.people_count() * 2, GameError::BadAccount);
    let a = &ctx.accounts;
    let purse = Purse {
        bar: a.bar.to_account_info(), bump: ctx.bumps.bar, vault: &a.ephemeral_vault,
        magic_program: &a.magic_program, permission_program: &a.permission_program,
    };
    let key = a.table.key();
    let seats = (0..SEATS).filter(|seat| table.is_person(*seat));
    for (seat, pair) in seats.zip(ctx.remaining_accounts.chunks(2)) {
        let (hand, bump) = Pubkey::find_program_address(&[HAND_SEED, key.as_ref(), &[seat as u8]], &crate::ID);
        require_keys_eq!(*pair[0].key, hand, GameError::BadAccount);
        purse.close(&pair[0], &pair[1], &[HAND_SEED, key.as_ref(), &[seat as u8], &[bump]])?;
    }
    purse.close(&a.sealed, &a.sealed_permission, &[SEALED_SEED, key.as_ref(), &[ctx.bumps.sealed]])?;
    let (host, nonce) = (table.people[0], table.nonce.to_le_bytes());
    let (expected, bump) = Pubkey::find_program_address(&[TABLE_SEED, host.as_ref(), &nonce], &crate::ID);
    require_keys_eq!(key, expected, GameError::BadAccount);
    purse.close(&a.table, &a.table_permission, &[TABLE_SEED, host.as_ref(), &nonce, &[bump]])?;
    ctx.accounts.bar.games += u64::from(table.phase == OVER);
    Ok(())
}

fn finished_with(table: &Table, now: i64) -> bool {
    match table.phase {
        SEATED => now > table.opened_at + WAITING,
        SHUFFLING => now > table.next_at + DRAWING,
        OVER => now > table.next_at + LINGER || (0..SEATS).all(|seat| table.collected[seat] || !table.is_person(seat)),
        _ => now > table.next_at + STUCK,
    }
}

/// Sent whenever somebody sits down, and again with the deal, so every table is cleared even if everyone leaves.
/// Each time, because the rollup won't have the crank wait for the hands of people who may never come.
pub fn keep_tidy<'info>(ctx: Context<'info, KeepTidy<'info>>) -> Result<()> {
    let table = &ctx.accounts.table;
    let seat = table.seat_of(&ctx.accounts.player.key()).ok_or(GameError::NotSeated)?;
    let task = 1 + seat + if table.phase == SEATED { 0 } else { SEATS };
    let accounts = ctx.remaining_accounts;
    let metas = accounts.iter().map(|info| AccountMeta { pubkey: *info.key, is_signer: false, is_writable: info.is_writable }).collect();
    let clear = Instruction { program_id: crate::ID, accounts: metas, data: anchor_lang::InstructionData::data(&crate::instruction::Clear {}) };
    let clock = crank_ix::Clockwork { id: crank_ix::task_id(&table.key(), task as i64), every_millis: CLEAR_MILLIS, times: CLEARS };
    crank_ix::schedule(ctx.accounts.player.to_account_info(), ctx.accounts.magic_program.to_account_info(), accounts, clock, clear)
}

#[derive(Accounts)]
pub struct Collect<'info> {
    pub player: Signer<'info>,
    #[account(mut, seeds = [BAR_SEED], bump)]
    pub bar: Box<Account<'info, Bar>>,
    #[account(mut, seeds = [TABLE_SEED, table.people[0].as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    /// CHECK: Our PDA, by its seeds. Created on a first visit.
    #[account(mut, seeds = [REGULAR_SEED, player.key().as_ref()], bump)]
    pub regular: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub ephemeral_vault: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(address = PERMISSION_PROGRAM_ID)]
    pub permission_program: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Clear<'info> {
    #[account(mut, seeds = [BAR_SEED], bump)]
    pub bar: Box<Account<'info, Bar>>,
    /// CHECK: Ours if it holds a table, and then its address is checked against its own contents.
    #[account(mut)]
    pub table: UncheckedAccount<'info>,
    /// CHECK: Our PDA, by its seeds.
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: UncheckedAccount<'info>,
    /// CHECK: By its seeds.
    #[account(mut, seeds = [PERMISSION_SEED, table.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub table_permission: UncheckedAccount<'info>,
    /// CHECK: By its seeds.
    #[account(mut, seeds = [PERMISSION_SEED, sealed.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub sealed_permission: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub ephemeral_vault: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(address = PERMISSION_PROGRAM_ID)]
    pub permission_program: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct KeepTidy<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [TABLE_SEED, table.people[0].as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    /// CHECK: Checked by address.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
}
