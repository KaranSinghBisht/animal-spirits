//! On Solana: a starter case for a new face, the buy-in, and handing the table to the private rollup.

use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::associated_token::{self, get_associated_token_address, AssociatedToken};
use anchor_spl::token::{self, Token, TokenAccount};
use ephemeral_rollups_sdk::access_control::structs::EphemeralPermission;
use ephemeral_rollups_sdk::anchor::delegate;
use ephemeral_rollups_sdk::cpi::DelegateConfig;

use super::setup::CARD_UNITS;
use crate::errors::GameError;
use crate::state::*;

const STARTER_SETS: u64 = 3;
/// MagicBlock's private (TEE) devnet rollup. Fixed here so nobody can hand their table to a rollup they run themselves.
const ROLLUP: Pubkey = pubkey!("MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo");
const CARDS: usize = CARD_UNITS.len();

/// Lends three buy-ins of any card the host has run out of. The tokens are worth nothing, so nobody is ever broke.
/// Remaining accounts: five mints, then the host's five card accounts.
pub fn starter<'info>(ctx: Context<'info, Starter<'info>>) -> Result<()> {
    let accounts = &ctx.remaining_accounts;
    require!(accounts.len() == CARDS * 2, GameError::BadAccount);
    let vault = &ctx.accounts.vault;
    let signer: &[&[u8]] = &[VAULT_SEED, &[vault.bump]];
    for index in 0..CARDS {
        let (mint, purse) = (&accounts[index], &accounts[CARDS + index]);
        require_keys_eq!(*mint.key, vault.cards[index], GameError::BadAccount);
        if balance(purse)? >= CARD_UNITS[index] {
            continue;
        }
        associated_token::create_idempotent(CpiContext::new(
            ctx.accounts.associated_token_program.key(),
            associated_token::Create {
                payer: ctx.accounts.host.to_account_info(),
                associated_token: purse.clone(),
                authority: ctx.accounts.host.to_account_info(),
                mint: mint.clone(),
                system_program: ctx.accounts.system_program.to_account_info(),
                token_program: ctx.accounts.token_program.to_account_info(),
            },
        ))?;
        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                token::MintTo { mint: mint.clone(), to: purse.clone(), authority: vault.to_account_info() },
                &[signer],
            ),
            CARD_UNITS[index] * STARTER_SETS,
        )?;
    }
    Ok(())
}

/// Zero for an account that doesn't exist yet.
fn balance(purse: &AccountInfo) -> Result<u64> {
    if purse.data_is_empty() {
        return Ok(0);
    }
    Ok(TokenAccount::try_deserialize(&mut &purse.try_borrow_data()?[..])?.amount)
}

/// Opens a table and moves one card of each asset into the vault.
/// Remaining accounts: the host's five card accounts, then the vault's five.
pub fn sit<'info>(ctx: Context<'info, Sit<'info>>, nonce: u64, animals: [u8; SEATS], player: Pubkey) -> Result<()> {
    let mut seen = [false; SEATS];
    for animal in animals {
        let slot = seen.get_mut(usize::from(animal)).ok_or(GameError::BadAnimals)?;
        require!(!*slot, GameError::BadAnimals);
        *slot = true;
    }
    fill(&mut ctx.accounts.table, ctx.accounts.host.key(), player, nonce, ctx.bumps.table, animals);
    let key = ctx.accounts.table.key();
    ctx.accounts.sealed.table = key;
    ctx.accounts.sealed.last_cards = [NONE; 2];
    ctx.accounts.hand.table = key;
    ctx.accounts.hand.owner = ctx.accounts.host.key();
    ctx.accounts.hand.cards = [NONE; HAND_SIZE];
    buy_in(&ctx)?;
    prepay(&ctx)
}

fn fill(table: &mut Table, host: Pubkey, player: Pubkey, nonce: u64, bump: u8, animals: [u8; SEATS]) {
    table.host = host;
    table.player = player;
    table.nonce = nonce;
    table.bump = bump;
    table.animals = animals;
    table.alive = [true; SEATS];
    table.phase = SEATED;
    table.asset = NONE;
    table.last_seat = NONE;
    table.ringing = NONE;
    table.winner = NONE;
}

fn buy_in<'info>(ctx: &Context<'info, Sit<'info>>) -> Result<()> {
    let accounts = &ctx.remaining_accounts;
    require!(accounts.len() == CARDS * 2, GameError::BadAccount);
    let vault = &ctx.accounts.vault;
    for index in 0..CARDS {
        let store = &accounts[CARDS + index];
        require_keys_eq!(*store.key, get_associated_token_address(&vault.key(), &vault.cards[index]), GameError::BadAccount);
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                token::Transfer {
                    from: accounts[index].clone(),
                    to: store.clone(),
                    authority: ctx.accounts.host.to_account_info(),
                },
            ),
            CARD_UNITS[index],
        )?;
    }
    Ok(())
}

/// The rollup charges each account for its own permission record.
fn prepay(ctx: &Context<Sit>) -> Result<()> {
    let targets = [
        (ctx.accounts.table.to_account_info(), 0),
        (ctx.accounts.sealed.to_account_info(), 0),
        (ctx.accounts.hand.to_account_info(), 2),
    ];
    for (account, members) in targets {
        let rent = ephemeral_rollups_sdk::ephemeral_accounts::rent(EphemeralPermission::size_of(members) as u32);
        system_program::transfer(
            CpiContext::new(
                System::id(),
                system_program::Transfer { from: ctx.accounts.host.to_account_info(), to: account },
            ),
            rent,
        )?;
    }
    Ok(())
}

pub fn hand_over(ctx: Context<HandOver>, nonce: u64) -> Result<()> {
    let host = ctx.accounts.host.key();
    let nonce = nonce.to_le_bytes();
    let table = ctx.accounts.table.key();
    let config = || DelegateConfig { validator: Some(ctx.accounts.validator.key()), ..Default::default() };
    ctx.accounts.delegate_hand(&ctx.accounts.host, &[HAND_SEED, table.as_ref()], config())?;
    ctx.accounts.delegate_sealed(&ctx.accounts.host, &[SEALED_SEED, table.as_ref()], config())?;
    ctx.accounts.delegate_table(&ctx.accounts.host, &[TABLE_SEED, host.as_ref(), &nonce], config())?;
    Ok(())
}

#[derive(Accounts)]
pub struct Starter<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct Sit<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(init, payer = host, space = 8 + Table::INIT_SPACE, seeds = [TABLE_SEED, host.key().as_ref(), &nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(init, payer = host, space = 8 + Hand::INIT_SPACE, seeds = [HAND_SEED, table.key().as_ref()], bump)]
    pub hand: Box<Account<'info, Hand>>,
    #[account(init, payer = host, space = 8 + Sealed::INIT_SPACE, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct HandOver<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    /// CHECK: Our PDA, by its seeds.
    #[account(mut, del, seeds = [TABLE_SEED, host.key().as_ref(), &nonce.to_le_bytes()], bump)]
    pub table: UncheckedAccount<'info>,
    /// CHECK: Our PDA, by its seeds.
    #[account(mut, del, seeds = [HAND_SEED, table.key().as_ref()], bump)]
    pub hand: UncheckedAccount<'info>,
    /// CHECK: Our PDA, by its seeds.
    #[account(mut, del, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(address = ROLLUP)]
    pub validator: UncheckedAccount<'info>,
}
