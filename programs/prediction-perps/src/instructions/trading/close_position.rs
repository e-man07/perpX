use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};
use anchor_spl::token_interface::TokenAccount;


use crate::errors::PredictionPerpsError;
use crate::state::{GlobalConfig, Market, Position, PositionClosed, PositionSide};
use crate::utils::{calc_fee, calc_notional_usdc, calc_realized_pnl, validate_price_bounds};

/// Parameters for closing a position
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ClosePositionParams {
    /// Number of contracts to close (0 = close all)
    pub size: u64,
    /// Max price for shorts (slippage protection)
    pub max_price: Option<u64>,
    /// Min price for longs (slippage protection)
    pub min_price: Option<u64>,
}

/// Close all or part of a position
pub fn close_position(ctx: Context<ClosePosition>, params: ClosePositionParams) -> Result<()> {
    let clock = Clock::get()?;
    let config = &ctx.accounts.config;
    let market = &mut ctx.accounts.market;
    let position = &mut ctx.accounts.position;

    // Validate position is open
    require!(position.is_open(), PredictionPerpsError::PositionNotFound);

    // Validate position ownership
    require!(
        position.owner == ctx.accounts.owner.key(),
        PredictionPerpsError::Unauthorized
    );

    // Determine close size
    let close_size = if params.size == 0 || params.size >= position.size {
        position.size
    } else {
        params.size
    };

    // Get current price
    let current_price = market.mark_price;
    validate_price_bounds(current_price)?;

    // Slippage protection
    if let Some(max) = params.max_price {
        if position.side == PositionSide::Short {
            require!(current_price <= max, PredictionPerpsError::SlippageExceeded);
        }
    }
    if let Some(min) = params.min_price {
        if position.side == PositionSide::Long {
            require!(current_price >= min, PredictionPerpsError::SlippageExceeded);
        }
    }

    // Calculate PnL
    let pnl =
        calc_realized_pnl(&position.side, close_size, position.entry_price, current_price);

    // Calculate fee on closed notional
    let close_notional = calc_notional_usdc(close_size, current_price);
    let total_fee = calc_fee(close_notional, config.taker_fee_bps);

    // Split fee: 90% to treasury, 10% to insurance fund
    let insurance_fee = total_fee
        .saturating_mul(config.insurance_fund_fee_bps as u64)
        / 10_000;
    let treasury_fee = total_fee.saturating_sub(insurance_fee);

    // Calculate collateral to return (proportional if partial close)
    let collateral_to_return = if close_size == position.size {
        position.collateral
    } else {
        (position.collateral as u128 * close_size as u128 / position.size as u128) as u64
    };

    // Calculate final payout: collateral + pnl - fees
    let payout = if pnl >= 0 {
        collateral_to_return
            .saturating_add(pnl as u64)
            .saturating_sub(total_fee)
    } else {
        let loss = (-pnl) as u64;
        collateral_to_return.saturating_sub(loss).saturating_sub(total_fee)
    };

    let market_index_bytes = market.market_index.to_le_bytes();
    let vault_seeds = &[
        Market::VAULT_SEED,
        market_index_bytes.as_ref(),
        &[market.vault_bump],
    ];
    let signer_seeds = &[&vault_seeds[..]];

    // Transfer payout to user
    if payout > 0 {
        let transfer_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.market_vault.to_account_info(),
                to: ctx.accounts.user_collateral.to_account_info(),
                authority: ctx.accounts.market_vault.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(transfer_ctx, payout)?;
    }

    // Transfer treasury fee to treasury
    if treasury_fee > 0 {
        let transfer_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.market_vault.to_account_info(),
                to: ctx.accounts.treasury.to_account_info(),
                authority: ctx.accounts.market_vault.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(transfer_ctx, treasury_fee)?;
    }

    // Transfer insurance fee to insurance vault
    if insurance_fee > 0 {
        let transfer_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.market_vault.to_account_info(),
                to: ctx.accounts.insurance_vault.to_account_info(),
                authority: ctx.accounts.market_vault.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(transfer_ctx, insurance_fee)?;
    }

    msg!(
        "Fees collected: {} to treasury, {} to insurance",
        treasury_fee,
        insurance_fee
    );

    // Update market state
    match position.side {
        PositionSide::Long => {
            market.total_long_size = market.total_long_size.saturating_sub(close_size);
            market.total_long_collateral = market
                .total_long_collateral
                .saturating_sub(collateral_to_return);
        }
        PositionSide::Short => {
            market.total_short_size = market.total_short_size.saturating_sub(close_size);
            market.total_short_collateral = market
                .total_short_collateral
                .saturating_sub(collateral_to_return);
        }
    }
    market.open_interest = market.open_interest.saturating_sub(close_size);
    market.last_price = current_price;

    // Emit event
    emit!(PositionClosed {
        owner: position.owner,
        market: market.key(),
        side: position.side,
        size: close_size,
        entry_price: position.entry_price,
        exit_price: current_price,
        realized_pnl: pnl,
        fees_paid: total_fee,
        timestamp: clock.unix_timestamp,
    });

    // Update or close position
    if close_size == position.size {
        // Full close - position will be closed by anchor
        market.position_count = market.position_count.saturating_sub(1);
        position.size = 0;
        position.collateral = 0;

        msg!(
            "Position fully closed: PnL={}, payout={}",
            pnl,
            payout
        );
    } else {
        // Partial close - update remaining position
        position.size = position.size.saturating_sub(close_size);
        position.collateral = position.collateral.saturating_sub(collateral_to_return);
        position.realized_pnl = position.realized_pnl.saturating_add(pnl);
        position.total_fees_paid = position.total_fees_paid.saturating_add(total_fee);
        position.last_updated_at = clock.unix_timestamp;

        msg!(
            "Position partially closed: {} contracts remaining, PnL={}",
            position.size,
            pnl
        );
    }

    Ok(())
}

#[derive(Accounts)]
pub struct ClosePosition<'info> {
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

    /// Position to close
    #[account(
        mut,
        seeds = [Position::SEED_PREFIX, market.key().as_ref(), owner.key().as_ref()],
        bump = position.bump,
        has_one = owner @ PredictionPerpsError::Unauthorized,
        has_one = market @ PredictionPerpsError::InvalidParameter,
        close = owner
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

    /// Treasury token account for protocol fees
    #[account(
        mut,
        constraint = treasury.mint == config.collateral_mint @ PredictionPerpsError::InvalidCollateralMint
    )]
    pub treasury: InterfaceAccount<'info, TokenAccount>,

    /// Insurance fund vault
    #[account(
        mut,
        seeds = [b"insurance_vault"],
        bump
    )]
    pub insurance_vault: InterfaceAccount<'info, TokenAccount>,

    /// Token program
    pub token_program: Program<'info, Token>,

    /// System program
    pub system_program: Program<'info, System>,
}
