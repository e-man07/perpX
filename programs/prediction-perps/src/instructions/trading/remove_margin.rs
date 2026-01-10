use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};
use anchor_spl::token_interface::TokenAccount;


use crate::errors::PredictionPerpsError;
use crate::state::{GlobalConfig, Market, Position};
use crate::utils::{
    calc_liquidation_price, calc_margin_ratio_bps, calc_notional_usdc, calc_unrealized_pnl,
};

/// Remove excess collateral from a position
pub fn remove_margin(ctx: Context<RemoveMargin>, amount: u64) -> Result<()> {
    let clock = Clock::get()?;
    let config = &ctx.accounts.config;
    let market = &mut ctx.accounts.market;
    let position = &mut ctx.accounts.position;

    // Validate position is open
    require!(position.is_open(), PredictionPerpsError::PositionNotFound);

    // Validate amount
    require!(amount > 0, PredictionPerpsError::InvalidParameter);
    require!(
        amount < position.collateral,
        PredictionPerpsError::WithdrawalExceedsAvailable
    );

    // Calculate current unrealized PnL
    let current_price = market.mark_price;
    let unrealized_pnl =
        calc_unrealized_pnl(&position.side, position.size, position.entry_price, current_price);

    // Calculate new collateral after withdrawal
    let new_collateral = position.collateral.saturating_sub(amount);

    // Calculate notional value
    let notional = calc_notional_usdc(position.size, current_price);

    // Check new margin ratio is above maintenance
    let new_margin_ratio = calc_margin_ratio_bps(new_collateral, unrealized_pnl, notional);
    require!(
        new_margin_ratio >= config.maintenance_margin_bps as u64,
        PredictionPerpsError::CannotRemoveMarginBelowMaintenance
    );

    // Calculate new liquidation price
    let new_liquidation_price = calc_liquidation_price(
        &position.side,
        position.entry_price,
        new_collateral,
        position.size,
        config.maintenance_margin_bps,
    );

    // Validate liquidation price is reasonable
    // For longs: liq price should be below current price
    // For shorts: liq price should be above current price
    match position.side {
        crate::state::PositionSide::Long => {
            require!(
                new_liquidation_price < current_price,
                PredictionPerpsError::CannotRemoveMarginBelowMaintenance
            );
        }
        crate::state::PositionSide::Short => {
            require!(
                new_liquidation_price > current_price,
                PredictionPerpsError::CannotRemoveMarginBelowMaintenance
            );
        }
    }

    // Transfer collateral from vault to user
    let market_index_bytes = market.market_index.to_le_bytes();
    let vault_seeds = &[
        Market::VAULT_SEED,
        market_index_bytes.as_ref(),
        &[market.vault_bump],
    ];
    let signer_seeds = &[&vault_seeds[..]];

    let transfer_ctx = CpiContext::new_with_signer(
        ctx.accounts.token_program.to_account_info(),
        Transfer {
            from: ctx.accounts.market_vault.to_account_info(),
            to: ctx.accounts.user_collateral.to_account_info(),
            authority: ctx.accounts.market_vault.to_account_info(),
        },
        signer_seeds,
    );
    token::transfer(transfer_ctx, amount)?;

    // Update position
    position.collateral = new_collateral;
    position.liquidation_price = new_liquidation_price;
    position.last_margin_ratio = new_margin_ratio;
    position.last_updated_at = clock.unix_timestamp;

    // Update market collateral tracking
    match position.side {
        crate::state::PositionSide::Long => {
            market.total_long_collateral = market.total_long_collateral.saturating_sub(amount);
        }
        crate::state::PositionSide::Short => {
            market.total_short_collateral = market.total_short_collateral.saturating_sub(amount);
        }
    }

    emit!(MarginRemoved {
        owner: position.owner,
        market: market.key(),
        amount,
        new_collateral,
        new_liquidation_price,
        new_margin_ratio,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Removed {} margin. New liq price: {}, margin ratio: {} bps",
        amount,
        new_liquidation_price,
        new_margin_ratio
    );

    Ok(())
}

#[derive(Accounts)]
pub struct RemoveMargin<'info> {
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

    /// Position to remove margin from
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

/// Event emitted when margin is removed
#[event]
pub struct MarginRemoved {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub amount: u64,
    pub new_collateral: u64,
    pub new_liquidation_price: u64,
    pub new_margin_ratio: u64,
    pub timestamp: i64,
}
