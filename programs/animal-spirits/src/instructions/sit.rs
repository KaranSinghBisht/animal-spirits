//! On the private rollup: open a table, or play one of the animals at a friend's.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::access_control::structs::PERMISSION_SEED;
use ephemeral_rollups_sdk::consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID};

use super::deposit::{Purse, Readers};
use crate::errors::GameError;
use crate::state::*;

/// A new table with `animals` in playing order. You are the first, and house animals play the rest until somebody joins.
pub fn open_table(ctx: Context<OpenTable>, nonce: u64, animals: [u8; SEATS], salt: [u8; 32], code: [u8; CODE_SIZE]) -> Result<()> {
    let mut seen = [false; SEATS];
    for animal in animals {
        let slot = seen.get_mut(usize::from(animal)).ok_or(GameError::BadAnimals)?;
        require!(!*slot, GameError::BadAnimals);
        *slot = true;
    }
    let a = &ctx.accounts;
    let (host, key, number) = (a.player.key(), a.table.key(), nonce.to_le_bytes());
    let purse = Purse {
        bar: a.bar.to_account_info(), bump: ctx.bumps.bar, vault: &a.ephemeral_vault,
        magic_program: &a.magic_program, permission_program: &a.permission_program,
    };
    let table_seeds: &[&[u8]] = &[TABLE_SEED, host.as_ref(), &number, &[ctx.bumps.table]];
    purse.open(&a.table, table_seeds, 8 + Table::INIT_SPACE, &*fresh_table(host, nonce, animals)?)?;
    purse.lock(&a.table, &a.table_permission, table_seeds, Readers::Everyone)?;

    let mut salts = [[0; 32]; SEATS];
    salts[0] = salt;
    let sealed = Box::new(Sealed {
        table: key, code, salts, vrf: [0; 32], seed: [0; 32], hands: [[NONE; HAND_SIZE]; SEATS], left: [0; SEATS], last_cards: [NONE; 2],
    });
    let sealed_seeds: &[&[u8]] = &[SEALED_SEED, key.as_ref(), &[ctx.bumps.sealed]];
    purse.open(&a.sealed, sealed_seeds, 8 + Sealed::INIT_SPACE, &*sealed)?;
    purse.lock(&a.sealed, &a.sealed_permission, sealed_seeds, Readers::Nobody)?;
    deal_in(&purse, &a.hand, &a.hand_permission, key, 0, host, ctx.bumps.hand)
}

#[inline(never)]
fn fresh_table(host: Pubkey, nonce: u64, animals: [u8; SEATS]) -> Result<Box<Table>> {
    let now = Clock::get()?.unix_timestamp;
    let mut people = [HOUSE; SEATS];
    people[0] = host;
    Ok(Box::new(Table {
        people, nonce, opened_at: now, phase: SEATED, animals, alive: [true; SEATS], cards: [0; SEATS], calls: [0; SEATS],
        out: [0; SEATS], missed: [0; SEATS], collected: [false; SEATS], round: 0, asset: NONE, turn: 0, start: 0, last_seat: NONE,
        last_count: 0, claimed: 0, ringing: NONE, winner: NONE, next_at: now, prices: [0; 4], moves: [0; 4], commitment: [0; 32],
        vrf: [0; 32], salts: [[0; 32]; SEATS], event_count: 0, events: [Event::default(); EVENTS],
    }))
}

/// Takes over a house animal before the cards are dealt. `code` comes with the link, so strangers can't take your friends' seats.
pub fn join(ctx: Context<Join>, seat: u8, salt: [u8; 32], code: [u8; CODE_SIZE]) -> Result<()> {
    let index = usize::from(seat);
    let player = ctx.accounts.player.key();
    let table = &mut ctx.accounts.table;
    require!(table.phase == SEATED, GameError::NotReady);
    require!(ctx.accounts.sealed.code == code, GameError::WrongCode);
    require!(index < SEATS && !table.is_person(index), GameError::SeatTaken);
    require!(table.seat_of(&player).is_none(), GameError::AlreadySeated);
    table.people[index] = player;
    ctx.accounts.sealed.salts[index] = salt;
    let a = &ctx.accounts;
    let purse = Purse {
        bar: a.bar.to_account_info(), bump: ctx.bumps.bar, vault: &a.ephemeral_vault,
        magic_program: &a.magic_program, permission_program: &a.permission_program,
    };
    deal_in(&purse, &a.hand, &a.hand_permission, a.table.key(), seat, player, ctx.bumps.hand)
}

/// An empty hand that only its owner may read.
fn deal_in<'info>(
    purse: &Purse<'_, 'info>, hand: &AccountInfo<'info>, permission: &AccountInfo<'info>, table: Pubkey, seat: u8, owner: Pubkey, bump: u8,
) -> Result<()> {
    let seeds: &[&[u8]] = &[HAND_SEED, table.as_ref(), &[seat], &[bump]];
    let empty = Hand { table, seat, round: 0, cards: [NONE; HAND_SIZE], left: 0 };
    purse.open(hand, seeds, 8 + Hand::INIT_SPACE, &empty)?;
    purse.lock(hand, permission, seeds, Readers::Only(owner))
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct OpenTable<'info> {
    pub player: Signer<'info>,
    #[account(mut, seeds = [BAR_SEED], bump)]
    pub bar: Box<Account<'info, Bar>>,
    /// CHECK: Created here.
    #[account(mut, seeds = [TABLE_SEED, player.key().as_ref(), &nonce.to_le_bytes()], bump)]
    pub table: UncheckedAccount<'info>,
    /// CHECK: Created here.
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: UncheckedAccount<'info>,
    /// CHECK: Created here.
    #[account(mut, seeds = [HAND_SEED, table.key().as_ref(), &[0]], bump)]
    pub hand: UncheckedAccount<'info>,
    /// CHECK: Created by the permission program at this address.
    #[account(mut, seeds = [PERMISSION_SEED, table.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub table_permission: UncheckedAccount<'info>,
    /// CHECK: Created by the permission program at this address.
    #[account(mut, seeds = [PERMISSION_SEED, sealed.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub sealed_permission: UncheckedAccount<'info>,
    /// CHECK: Created by the permission program at this address.
    #[account(mut, seeds = [PERMISSION_SEED, hand.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub hand_permission: UncheckedAccount<'info>,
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
#[instruction(seat: u8)]
pub struct Join<'info> {
    pub player: Signer<'info>,
    #[account(mut, seeds = [BAR_SEED], bump)]
    pub bar: Box<Account<'info, Bar>>,
    #[account(mut, seeds = [TABLE_SEED, table.people[0].as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
    /// CHECK: Created here.
    #[account(mut, seeds = [HAND_SEED, table.key().as_ref(), &[seat]], bump)]
    pub hand: UncheckedAccount<'info>,
    /// CHECK: Created by the permission program at this address.
    #[account(mut, seeds = [PERMISSION_SEED, hand.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub hand_permission: UncheckedAccount<'info>,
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
