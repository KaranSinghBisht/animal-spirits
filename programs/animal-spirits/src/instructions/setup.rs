//! Once per deployment: the vault and its nine tokens, then the house's own stake.

use anchor_lang::prelude::*;
use anchor_spl::token::{mint_to, Mint, MintTo, Token, TokenAccount};

use crate::errors::GameError;
use crate::logic::cards::ASSETS;
use crate::state::{Vault, VAULT_SEED};

/// One card is worth about five dollars: 0.1 SOL, 0.0001 BTC, 0.004 ETH, 0.0015 oz of gold, 5 dollars.
pub const CARD_UNITS: [u64; ASSETS as usize + 1] = [100_000_000, 10_000, 400_000, 1_500, 5_000_000];

pub fn open_bar(ctx: Context<OpenBar>, cards: [Pubkey; 5], hats: [Pubkey; 4]) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    vault.admin = ctx.accounts.admin.key();
    vault.bump = ctx.bumps.vault;
    vault.cards = cards;
    vault.hats = hats;
    Ok(())
}

/// The house buys in with freshly minted cards, `sets` games' worth of one asset at a time.
pub fn stock(ctx: Context<Stock>, asset: u8, sets: u64) -> Result<()> {
    let index = usize::from(asset);
    require!(ctx.accounts.vault.cards.get(index) == Some(&ctx.accounts.mint.key()), GameError::BadAccount);
    let units = CARD_UNITS[index].checked_mul(sets).ok_or(GameError::NotReady)?;
    let vault = &ctx.accounts.vault;
    mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            MintTo {
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.store.to_account_info(),
                authority: vault.to_account_info(),
            },
            &[&[VAULT_SEED, &[vault.bump]]],
        ),
        units,
    )
}

#[derive(Accounts)]
pub struct OpenBar<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Vault::INIT_SPACE, seeds = [VAULT_SEED], bump)]
    pub vault: Account<'info, Vault>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Stock<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [VAULT_SEED], bump = vault.bump, has_one = admin)]
    pub vault: Account<'info, Vault>,
    #[account(mut)]
    pub mint: Account<'info, Mint>,
    #[account(mut, token::mint = mint, token::authority = vault)]
    pub store: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
