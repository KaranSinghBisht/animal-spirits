//! On Solana, once: open the bar and lend it to the private rollup. The admin can bring it home again.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::{commit, delegate};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::{FoldableIntentBuilder, MagicIntentBundleBuilder};

use crate::errors::GameError;
use crate::program::AnimalSpirits;
use crate::state::*;

/// MagicBlock's private (TEE) rollup, the same on devnet and mainnet. Fixed here so nobody can lend the bar to a rollup they run.
const ROLLUP: Pubkey = pubkey!("MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo");

pub fn open_bar(ctx: Context<OpenBar>) -> Result<()> {
    ctx.accounts.bar.admin = ctx.accounts.admin.key();
    Ok(())
}

pub fn lend_bar(ctx: Context<LendBar>) -> Result<()> {
    let config = DelegateConfig { validator: Some(ctx.accounts.validator.key()), ..Default::default() };
    ctx.accounts.delegate_bar(&ctx.accounts.admin, &[BAR_SEED], config)?;
    Ok(())
}

/// On the rollup. Saves the bar to Solana and hands it back, with whatever is left of the deposits.
pub fn bring_home(ctx: Context<BringHome>) -> Result<()> {
    MagicIntentBundleBuilder::new(
        ctx.accounts.admin.to_account_info(),
        ctx.accounts.magic_context.to_account_info(),
        ctx.accounts.magic_program.to_account_info(),
    )
    .commit_and_undelegate(&[ctx.accounts.bar.to_account_info()])
    .build_and_invoke()?;
    Ok(())
}

/// On Solana, after it came home: the admin gets its lamports back.
pub fn close_bar(_ctx: Context<CloseBar>) -> Result<()> {
    Ok(())
}

/// Only whoever may upgrade the program can open its one bar, so nobody else can get there first.
#[derive(Accounts)]
pub struct OpenBar<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Bar::INIT_SPACE, seeds = [BAR_SEED], bump)]
    pub bar: Account<'info, Bar>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ GameError::BadAccount)]
    pub program: Program<'info, AnimalSpirits>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ GameError::BadAccount)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
pub struct LendBar<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    /// CHECK: Our PDA, by its seeds. Its admin is checked below.
    #[account(mut, del, seeds = [BAR_SEED], bump, constraint = is_admin(&bar, &admin) @ GameError::BadAccount)]
    pub bar: UncheckedAccount<'info>,
    /// CHECK: Checked by address.
    #[account(address = ROLLUP)]
    pub validator: UncheckedAccount<'info>,
}

fn is_admin(bar: &AccountInfo, admin: &Signer) -> bool {
    bar.try_borrow_data().is_ok_and(|data| Bar::try_deserialize(&mut &data[..]).is_ok_and(|bar| bar.admin == admin.key()))
}

#[commit]
#[derive(Accounts)]
pub struct BringHome<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin, seeds = [BAR_SEED], bump)]
    pub bar: Account<'info, Bar>,
}

#[derive(Accounts)]
pub struct CloseBar<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, close = admin, has_one = admin, seeds = [BAR_SEED], bump)]
    pub bar: Account<'info, Bar>,
}
