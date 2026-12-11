//! Bide: wait before you buy.
//!
//! A small USDC time-lock. A user sets USDC aside in a vault that only this
//! program controls, for 30 minutes up to 72 hours. Funds can only ever go back to the
//! user who deposited them. There is no admin key.
//!
//! Unaudited hackathon build. Deposits are capped at 25 USDC in the program.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer};

declare_id!("66c977aF2AowCzKL64Sf5GeGmq3sBNGh5pcQzo7cyL5p");

/// Mainnet USDC. Deposits in any other mint are refused.
#[cfg(not(feature = "devnet"))]
pub const USDC_MINT: Pubkey = pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

/// Circle's devnet USDC, used only by the `devnet` build for free testing.
#[cfg(feature = "devnet")]
pub const USDC_MINT: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

/// 25 USDC (6 decimals). Enforced on chain, not only in the app.
pub const MAX_DEPOSIT: u64 = 25_000_000;

/// Shortest and longest wait, in seconds: 30 minutes and 72 hours.
pub const MIN_WAIT_SECONDS: u32 = 30 * 60;
pub const MAX_WAIT_SECONDS: u32 = 72 * 60 * 60;

/// How many times one bide can be extended with "Bide again".
pub const MAX_EXTENDS: u8 = 3;

pub const BIDE_SEED: &[u8] = b"bide";
pub const VAULT_SEED: &[u8] = b"vault";

#[program]
pub mod bide {
    use super::*;

    /// Moves USDC from the owner into a new vault and starts the wait.
    pub fn create_bide(
        ctx: Context<CreateBide>,
        bide_id: u64,
        amount: u64,
        wait_seconds: u32,
        strict: bool,
        target_mint: Pubkey,
    ) -> Result<()> {
        require!(amount > 0, BideError::ZeroAmount);
        require!(amount <= MAX_DEPOSIT, BideError::OverCap);
        require!(target_mint != USDC_MINT, BideError::TargetIsUsdc);
        let wait = checked_wait(wait_seconds)?;

        let now = Clock::get()?.unix_timestamp;

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.owner_usdc.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            amount,
        )?;

        let bide = &mut ctx.accounts.bide;
        bide.owner = ctx.accounts.owner.key();
        bide.target_mint = target_mint;
        bide.bide_id = bide_id;
        bide.amount = amount;
        bide.created_at = now;
        bide.unlock_at = now.checked_add(wait).ok_or(BideError::MathOverflow)?;
        bide.status = BideStatus::Active;
        bide.strict = strict;
        bide.extend_count = 0;
        bide.bump = ctx.bumps.bide;
        bide.vault_bump = ctx.bumps.vault;

        emit!(BideCreated {
            bide: bide.key(),
            owner: bide.owner,
            target_mint,
            amount,
            unlock_at: bide.unlock_at,
            strict,
        });
        Ok(())
    }

    /// Returns the USDC to the owner and closes the bide.
    /// Any time when strict is off; only after the wait when strict is on.
    pub fn cancel(ctx: Context<SettleBide>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let bide = &ctx.accounts.bide;
        if bide.strict {
            require!(now >= bide.unlock_at, BideError::StrictLocked);
        }
        settle(ctx, false)
    }

    /// "Bide again": after the wait, starts a new wait. The USDC stays put.
    pub fn extend(ctx: Context<ExtendBide>, wait_seconds: u32) -> Result<()> {
        let wait = checked_wait(wait_seconds)?;
        let now = Clock::get()?.unix_timestamp;
        let bide = &mut ctx.accounts.bide;
        require!(now >= bide.unlock_at, BideError::StillWaiting);
        require!(bide.extend_count < MAX_EXTENDS, BideError::TooManyExtends);

        bide.unlock_at = now.checked_add(wait).ok_or(BideError::MathOverflow)?;
        bide.extend_count += 1;
        bide.status = BideStatus::Extended;

        emit!(BideExtended {
            bide: bide.key(),
            unlock_at: bide.unlock_at,
            extend_count: bide.extend_count,
        });
        Ok(())
    }

    /// After the wait, returns the USDC to the owner and closes the bide.
    /// For "Buy now" the app puts this first and the Jupiter swap after it,
    /// in the same transaction.
    pub fn release(ctx: Context<SettleBide>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(now >= ctx.accounts.bide.unlock_at, BideError::StillWaiting);
        settle(ctx, true)
    }
}

/// A wait must be from 30 minutes to 72 hours.
fn checked_wait(wait_seconds: u32) -> Result<i64> {
    require!(
        (MIN_WAIT_SECONDS..=MAX_WAIT_SECONDS).contains(&wait_seconds),
        BideError::WaitOutOfRange
    );
    Ok(i64::from(wait_seconds))
}

/// Shared by cancel and release: vault -> owner, then close the vault.
/// The bide account itself is closed by `close = owner` on SettleBide,
/// so it can never be settled twice.
fn settle(ctx: Context<SettleBide>, released: bool) -> Result<()> {
    let bide = &ctx.accounts.bide;
    let owner_key = bide.owner;
    let id_bytes = bide.bide_id.to_le_bytes();
    let seeds: &[&[u8]] = &[BIDE_SEED, owner_key.as_ref(), &id_bytes, &[bide.bump]];
    let signer = &[seeds];

    let amount = ctx.accounts.vault.amount;

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.vault.to_account_info(),
                to: ctx.accounts.owner_usdc.to_account_info(),
                authority: ctx.accounts.bide.to_account_info(),
            },
            signer,
        ),
        amount,
    )?;

    token::close_account(CpiContext::new_with_signer(
        ctx.accounts.token_program.key(),
        CloseAccount {
            account: ctx.accounts.vault.to_account_info(),
            destination: ctx.accounts.owner.to_account_info(),
            authority: ctx.accounts.bide.to_account_info(),
        },
        signer,
    ))?;

    emit!(BideClosed {
        bide: ctx.accounts.bide.key(),
        owner: owner_key,
        amount,
        released,
    });
    Ok(())
}

#[derive(Accounts)]
#[instruction(bide_id: u64)]
pub struct CreateBide<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(address = USDC_MINT @ BideError::WrongMint)]
    pub usdc_mint: Account<'info, Mint>,

    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = owner,
    )]
    pub owner_usdc: Account<'info, TokenAccount>,

    #[account(
        init,
        payer = owner,
        space = 8 + Bide::INIT_SPACE,
        seeds = [BIDE_SEED, owner.key().as_ref(), &bide_id.to_le_bytes()],
        bump,
    )]
    pub bide: Account<'info, Bide>,

    /// USDC vault, owned by the bide PDA.
    #[account(
        init,
        payer = owner,
        seeds = [VAULT_SEED, bide.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = bide,
    )]
    pub vault: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SettleBide<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(address = USDC_MINT @ BideError::WrongMint)]
    pub usdc_mint: Account<'info, Mint>,

    /// Funds only ever go back to a USDC account the owner controls.
    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = owner,
    )]
    pub owner_usdc: Account<'info, TokenAccount>,

    #[account(
        mut,
        has_one = owner @ BideError::NotOwner,
        seeds = [BIDE_SEED, owner.key().as_ref(), &bide.bide_id.to_le_bytes()],
        bump = bide.bump,
        close = owner,
    )]
    pub bide: Account<'info, Bide>,

    #[account(
        mut,
        seeds = [VAULT_SEED, bide.key().as_ref()],
        bump = bide.vault_bump,
        token::mint = usdc_mint,
        token::authority = bide,
    )]
    pub vault: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ExtendBide<'info> {
    pub owner: Signer<'info>,

    #[account(
        mut,
        has_one = owner @ BideError::NotOwner,
        seeds = [BIDE_SEED, owner.key().as_ref(), &bide.bide_id.to_le_bytes()],
        bump = bide.bump,
    )]
    pub bide: Account<'info, Bide>,
}

#[account]
#[derive(InitSpace)]
pub struct Bide {
    pub owner: Pubkey,
    pub target_mint: Pubkey,
    pub bide_id: u64,
    /// USDC deposited, in base units (6 decimals).
    pub amount: u64,
    pub created_at: i64,
    pub unlock_at: i64,
    pub status: BideStatus,
    pub strict: bool,
    pub extend_count: u8,
    pub bump: u8,
    pub vault_bump: u8,
}

/// A settled bide is closed, so only these two states exist on chain.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum BideStatus {
    Active,
    Extended,
}

#[event]
pub struct BideCreated {
    pub bide: Pubkey,
    pub owner: Pubkey,
    pub target_mint: Pubkey,
    pub amount: u64,
    pub unlock_at: i64,
    pub strict: bool,
}

#[event]
pub struct BideExtended {
    pub bide: Pubkey,
    pub unlock_at: i64,
    pub extend_count: u8,
}

#[event]
pub struct BideClosed {
    pub bide: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    /// true for release, false for cancel.
    pub released: bool,
}

#[error_code]
pub enum BideError {
    #[msg("Amount must be more than zero")]
    ZeroAmount,
    #[msg("Amount is over the 25 USDC cap for this build")]
    OverCap,
    #[msg("The token to buy can't be USDC")]
    TargetIsUsdc,
    #[msg("Deposits must be USDC")]
    WrongMint,
    #[msg("Only the owner can do this")]
    NotOwner,
    #[msg("The wait hasn't ended yet")]
    StillWaiting,
    #[msg("Strict mode: cancel unlocks when the wait ends")]
    StrictLocked,
    #[msg("This bide has already been extended the maximum number of times")]
    TooManyExtends,
    #[msg("Time overflow")]
    MathOverflow,
    #[msg("Choose a wait between 30 minutes and 72 hours")]
    WaitOutOfRange,
}
