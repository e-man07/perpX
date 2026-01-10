use anchor_lang::prelude::*;

use crate::errors::PredictionPerpsError;
use crate::state::{GlobalConfig, Market, Position};
use crate::utils::{calc_margin_ratio_bps, calc_notional_usdc, calc_unrealized_pnl, is_liquidatable};

/// Check if a position needs liquidation
/// Returns the position's current margin ratio for keeper bots to prioritize
pub fn check_liquidation(ctx: Context<CheckLiquidation>) -> Result<LiquidationStatus> {
    let config = &ctx.accounts.config;
    let market = &ctx.accounts.market;
    let position = &ctx.accounts.position;

    // Verify position is open
    if !position.is_open() {
        return Ok(LiquidationStatus {
            is_liquidatable: false,
            margin_ratio_bps: 0,
            unrealized_pnl: 0,
            equity: 0,
            deficit: 0,
        });
    }

    // Get current price
    let current_price = market.mark_price;

    // Calculate PnL and margin
    let unrealized_pnl =
        calc_unrealized_pnl(&position.side, position.size, position.entry_price, current_price);
    let notional = calc_notional_usdc(position.size, current_price);
    let equity = position.collateral as i64 + unrealized_pnl;
    let margin_ratio = calc_margin_ratio_bps(position.collateral, unrealized_pnl, notional);

    // Check liquidation status
    let liquidatable = is_liquidatable(
        position.collateral,
        unrealized_pnl,
        notional,
        config.maintenance_margin_bps,
    );

    // Calculate deficit if underwater
    let deficit = if equity < 0 { (-equity) as u64 } else { 0 };

    Ok(LiquidationStatus {
        is_liquidatable: liquidatable,
        margin_ratio_bps: margin_ratio,
        unrealized_pnl,
        equity,
        deficit,
    })
}

/// Update mark price for a market (oracle update)
pub fn update_mark_price(ctx: Context<UpdateMarkPrice>, new_price: u64) -> Result<()> {
    let market = &mut ctx.accounts.market;

    // Validate price bounds (0-100 for prediction markets)
    require!(
        new_price <= 100,
        PredictionPerpsError::InvalidPrice
    );

    let old_price = market.mark_price;
    market.mark_price = new_price;
    market.index_price = new_price;

    emit!(MarkPriceUpdated {
        market: market.key(),
        market_index: market.market_index,
        old_price,
        new_price,
        timestamp: Clock::get()?.unix_timestamp,
    });

    msg!(
        "Mark price updated: {} -> {} for market {}",
        old_price,
        new_price,
        market.market_index
    );

    Ok(())
}

#[derive(Accounts)]
pub struct CheckLiquidation<'info> {
    /// Global configuration
    #[account(
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// Market
    #[account(has_one = config @ PredictionPerpsError::InvalidParameter)]
    pub market: Box<Account<'info, Market>>,

    /// Position to check
    #[account(has_one = market @ PredictionPerpsError::InvalidParameter)]
    pub position: Box<Account<'info, Position>>,
}

#[derive(Accounts)]
pub struct UpdateMarkPrice<'info> {
    /// Authority for price updates
    pub authority: Signer<'info>,

    /// Global configuration
    #[account(
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump,
        has_one = authority @ PredictionPerpsError::Unauthorized
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// Market to update
    #[account(
        mut,
        has_one = config @ PredictionPerpsError::InvalidParameter
    )]
    pub market: Box<Account<'info, Market>>,
}

/// Liquidation status returned by check_liquidation
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct LiquidationStatus {
    pub is_liquidatable: bool,
    pub margin_ratio_bps: u64,
    pub unrealized_pnl: i64,
    pub equity: i64,
    pub deficit: u64,
}

/// Event emitted when mark price is updated
#[event]
pub struct MarkPriceUpdated {
    pub market: Pubkey,
    pub market_index: u32,
    pub old_price: u64,
    pub new_price: u64,
    pub timestamp: i64,
}
