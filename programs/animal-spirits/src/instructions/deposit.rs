//! Accounts that live only on the rollup. The bar pays each one's small deposit, and gets it back when it closes.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::access_control::instructions::{CloseEphemeralPermissionCpi, CreateEphemeralPermissionCpi};
use ephemeral_rollups_sdk::access_control::structs::{
    EphemeralMembersArgs, Member, TX_BALANCES_FLAG, TX_LOGS_FLAG, TX_MESSAGE_FLAG,
};
use ephemeral_rollups_sdk::ephemeral_accounts::EphemeralAccount;

use crate::errors::GameError;
use crate::state::BAR_SEED;

/// The bar keeps this much, so its own account never runs dry.
const RESERVE: u64 = 2_000_000;

pub enum Readers {
    Everyone,
    Only(Pubkey),
    Nobody,
}

/// The accounts every deposit needs.
pub struct Purse<'a, 'info> {
    pub bar: AccountInfo<'info>,
    pub bump: u8,
    pub vault: &'a AccountInfo<'info>,
    pub magic_program: &'a AccountInfo<'info>,
    pub permission_program: &'a AccountInfo<'info>,
}

impl<'info> Purse<'_, 'info> {
    /// Creates an account and writes its first contents. Whoever may read it is settled in the same transaction.
    pub fn open<T>(&self, account: &AccountInfo<'info>, seeds: &[&[u8]], space: usize, first: &T) -> Result<()>
    where
        T: AccountSerialize,
    {
        require!(self.bar.lamports() > RESERVE, GameError::BarFull);
        let bar_seeds: &[&[u8]] = &[BAR_SEED, &[self.bump]];
        EphemeralAccount::new(&self.bar, account, self.vault)
            .with_signer_seeds(&[bar_seeds, seeds])
            .create(space as u32)?;
        first.try_serialize(&mut &mut account.try_borrow_mut_data()?[..])
    }

    pub fn lock(&self, account: &AccountInfo<'info>, permission: &AccountInfo<'info>, seeds: &[&[u8]], readers: Readers) -> Result<()> {
        let member = |pubkey| Member { flags: TX_LOGS_FLAG | TX_MESSAGE_FLAG | TX_BALANCES_FLAG, pubkey };
        let (is_private, members) = match readers {
            Readers::Everyone => (false, vec![]),
            Readers::Only(person) => (true, vec![member(person)]),
            Readers::Nobody => (true, vec![]),
        };
        CreateEphemeralPermissionCpi {
            payer: self.bar.clone(),
            permissioned_account: account.clone(),
            permission: permission.clone(),
            vault: self.vault.clone(),
            magic_program: self.magic_program.clone(),
            permission_program: self.permission_program.clone(),
            args: EphemeralMembersArgs { is_private, members },
        }
        .invoke_signed(&[&[BAR_SEED, &[self.bump]], seeds])?;
        Ok(())
    }

    /// Wipes the account before its lock comes off, so nothing hidden is readable in between.
    pub fn close(&self, account: &AccountInfo<'info>, permission: &AccountInfo<'info>, seeds: &[&[u8]]) -> Result<()> {
        let bar_seeds: &[&[u8]] = &[BAR_SEED, &[self.bump]];
        account.try_borrow_mut_data()?.fill(0);
        CloseEphemeralPermissionCpi {
            permissioned_account: account.clone(),
            permission: permission.clone(),
            payer: self.bar.clone(),
            authority: self.bar.clone(),
            vault: self.vault.clone(),
            magic_program: self.magic_program.clone(),
            permission_program: self.permission_program.clone(),
            authority_is_signer: false,
        }
        .invoke_signed(&[bar_seeds, seeds])?;
        EphemeralAccount::new(&self.bar, account, self.vault).with_signer_seeds(&[bar_seeds]).close()?;
        Ok(())
    }
}
