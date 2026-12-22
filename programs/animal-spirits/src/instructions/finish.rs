//! The result goes back to Solana, and the vault pays whoever is still sitting.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::{self, get_associated_token_address, AssociatedToken};
use anchor_spl::token::{self, Token};
use ephemeral_rollups_sdk::anchor::commit;
use ephemeral_rollups_sdk::ephem::{FoldableIntentBuilder, MagicIntentBundleBuilder};

use super::setup::CARD_UNITS;
use crate::errors::GameError;
use crate::logic::rules::HOST;
use crate::state::*;

const CARDS: usize = CARD_UNITS.len();

/// On the rollup, once the game is over. Anyone may send it; the accounts say who won.
pub fn close_table(ctx: Context<CloseTable>) -> Result<()> {
    require!(ctx.accounts.table.phase == OVER, GameError::NotReady);
    MagicIntentBundleBuilder::new(
        ctx.accounts.payer.to_account_info(),
        ctx.accounts.magic_context.to_account_info(),
        ctx.accounts.magic_program.to_account_info(),
    )
    .commit_and_undelegate(&[
        ctx.accounts.table.to_account_info(),
        ctx.accounts.hand.to_account_info(),
        ctx.accounts.sealed.to_account_info(),
    ])
    .build_and_invoke()?;
    Ok(())
}

/// On Solana. The whole pot goes to the host if the host won. Hats come either way.
/// Remaining accounts: vault's five cards, host's five, four hat mints, host's four hat accounts.
pub fn settle<'info>(ctx: Context<'info, Settle<'info>>) -> Result<()> {
    let table = &ctx.accounts.table;
    require!(table.phase == OVER && !table.settled, GameError::NotReady);
    let accounts = &ctx.remaining_accounts;
    require!(accounts.len() == CARDS * 2 + SEATS * 2, GameError::BadAccount);
    if usize::from(table.winner) == HOST {
        pay_pot(&ctx)?;
    }
    for seat in 1..SEATS {
        if outlasted(table, seat) {
            give_hat(&ctx, usize::from(table.animals[seat]))?;
        }
    }
    ctx.accounts.table.settled = true;
    ctx.accounts.vault.games += 1;
    Ok(())
}

/// A seat's third phone, or any margin call, before the host's own. `out` holds the order they left in.
fn outlasted(table: &Table, seat: usize) -> bool {
    let place = |seat: usize| if table.out[seat] == 0 { u8::MAX } else { table.out[seat] };
    place(seat) < place(HOST)
}

fn pay_pot<'info>(ctx: &Context<'info, Settle<'info>>) -> Result<()> {
    let vault = &ctx.accounts.vault;
    let accounts = &ctx.remaining_accounts;
    for index in 0..CARDS {
        let (store, purse) = (&accounts[index], &accounts[CARDS + index]);
        let mint = &vault.cards[index];
        require_keys_eq!(*store.key, get_associated_token_address(&vault.key(), mint), GameError::BadAccount);
        require_keys_eq!(*purse.key, get_associated_token_address(&ctx.accounts.table.host, mint), GameError::BadAccount);
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                token::Transfer { from: store.clone(), to: purse.clone(), authority: vault.to_account_info() },
                &[&[VAULT_SEED, &[vault.bump]]],
            ),
            CARD_UNITS[index] * SEATS as u64,
        )?;
    }
    Ok(())
}

fn give_hat<'info>(ctx: &Context<'info, Settle<'info>>, animal: usize) -> Result<()> {
    let hats = &ctx.remaining_accounts[CARDS * 2..];
    let (mint, rack) = (&hats[animal], &hats[SEATS + animal]);
    let vault = &ctx.accounts.vault;
    require_keys_eq!(*mint.key, vault.hats[animal], GameError::BadAccount);
    associated_token::create_idempotent(CpiContext::new(
        ctx.accounts.associated_token_program.key(),
        associated_token::Create {
            payer: ctx.accounts.payer.to_account_info(),
            associated_token: rack.clone(),
            authority: ctx.accounts.host.to_account_info(),
            mint: mint.clone(),
            system_program: ctx.accounts.system_program.to_account_info(),
            token_program: ctx.accounts.token_program.to_account_info(),
        },
    ))?;
    token::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            token::MintTo { mint: mint.clone(), to: rack.clone(), authority: vault.to_account_info() },
            &[&[VAULT_SEED, &[vault.bump]]],
        ),
        1,
    )
}

#[commit]
#[derive(Accounts)]
pub struct CloseTable<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [TABLE_SEED, table.host.as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [HAND_SEED, table.key().as_ref()], bump)]
    pub hand: Box<Account<'info, Hand>>,
    #[account(mut, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
}

#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: The person who sat down. Matched against the table; receives the pot, the hats and the rent.
    #[account(mut, address = table.host)]
    pub host: UncheckedAccount<'info>,
    #[account(mut, seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [TABLE_SEED, table.host.as_ref(), &table.nonce.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, close = host, seeds = [HAND_SEED, table.key().as_ref()], bump)]
    pub hand: Box<Account<'info, Hand>>,
    #[account(mut, close = host, seeds = [SEALED_SEED, table.key().as_ref()], bump)]
    pub sealed: Box<Account<'info, Sealed>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}
