use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};
use anchor_spl::token_interface::TokenAccount;


use crate::errors::PredictionPerpsError;
use crate::state::{GlobalConfig, Market, Position};
use crate::utils::calc_liquidation_price;

/// Add collateral to an existing position
pub fn add_margin(ctx: Context<AddMargin>, amount: u64) -> Result<()> {
    let clock = Clock::get()?;
    let config = &ctx.accounts.config;
    let market = &mut ctx.accounts.market;
    let position = &mut ctx.accounts.position;

    // Validate position is open
    require!(position.is_open(), PredictionPerpsError::PositionNotFound);

    // Validate amount
    require!(amount > 0, PredictionPerpsError::InvalidParameter);

    // Transfer collateral from user to vault
    let transfer_ctx = CpiContext::new(
        ctx.accounts.token_program.to_account_info(),
        Transfer {
            from: ctx.accounts.user_collateral.to_account_info(),
            to: ctx.accounts.market_vault.to_account_info(),
            authority: ctx.accounts.owner.to_account_info(),
        },
    );
    token::transfer(transfer_ctx, amount)?;

    // Update position collateral
    position.collateral = position.collateral.saturating_add(amount);

    // Recalculate liquidation price with new collateral
    let new_liquidation_price = calc_liquidation_price(
        &position.side,
        position.entry_price,
        position.collateral,
        position.size,
        config.maintenance_margin_bps,
    );
    position.liquidation_price = new_liquidation_price;
    position.last_updated_at = clock.unix_timestamp;

    // Update market collateral tracking
    match position.side {
        crate::state::PositionSide::Long => {
            market.total_long_collateral = market.total_long_collateral.saturating_add(amount);
        }
        crate::state::PositionSide::Short => {
            market.total_short_collateral = market.total_short_collateral.saturating_add(amount);
        }
    }

    emit!(MarginAdded {
        owner: position.owner,
        market: market.key(),
        amount,
        new_collateral: position.collateral,
        new_liquidation_price,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Added {} margin. New liquidation price: {}",
        amount,
        new_liquidation_price
    );

    Ok(())
}

#[derive(Accounts)]
pub struct AddMargin<'info> {
    /// Position owner
    #[account(mut)]
    pub owner: Signer<'info>,

    /// Global configuration
    #[account(
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// Market
    #[account(
        mut,
        has_one = config @ PredictionPerpsError::InvalidParameter
    )]
    pub market: Box<Account<'info, Market>>,

    /// Position to add margin to
    #[account(
        mut,
        seeds = [Position::SEED_PREFIX, market.key().as_ref(), owner.key().as_ref()],
        bump = position.bump,
        has_one = owner @ PredictionPerpsError::Unauthorized,
        has_one = market @ PredictionPerpsError::InvalidParameter
    )]
    pub position: Box<Account<'info, Position>>,

    /// User's collateral token account
    #[account(
        mut,
        constraint = user_collateral.mint == config.collateral_mint @ PredictionPerpsError::InvalidCollateralMint
    )]
    pub user_collateral: InterfaceAccount<'info, TokenAccount>,

    /// Market vault
    #[account(
        mut,
        seeds = [Market::VAULT_SEED, market.market_index.to_le_bytes().as_ref()],
        bump = market.vault_bump
    )]
    pub market_vault: InterfaceAccount<'info, TokenAccount>,

    /// Token program
    pub token_program: Program<'info, Token>,
}

/// Event emitted when margin is added
#[event]
pub struct MarginAdded {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub amount: u64,
    pub new_collateral: u64,
    pub new_liquidation_price: u64,
    pub timestamp: i64,
}
