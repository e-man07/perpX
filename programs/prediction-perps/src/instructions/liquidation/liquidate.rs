use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};
use anchor_spl::token_interface::TokenAccount;


use crate::errors::PredictionPerpsError;
use crate::state::{
    GlobalConfig, InsuranceFund, Market, Position, PositionLiquidated, PositionSide,
};
use crate::utils::{
    calc_equity, calc_liquidation_fees, calc_notional_usdc,
    calc_unrealized_pnl, is_liquidatable,
};

/// Liquidate an underwater position
pub fn liquidate(ctx: Context<Liquidate>) -> Result<()> {
    let clock = Clock::get()?;
    let config = &ctx.accounts.config;
    let market = &mut ctx.accounts.market;
    let position = &mut ctx.accounts.position;
    let insurance_fund = &mut ctx.accounts.insurance_fund;

    // Validate position is open
    require!(position.is_open(), PredictionPerpsError::PositionNotFound);

    // Get current mark price
    let current_price = market.mark_price;

    // Calculate current PnL and margin
    let unrealized_pnl =
        calc_unrealized_pnl(&position.side, position.size, position.entry_price, current_price);
    let notional = calc_notional_usdc(position.size, current_price);

    // Check if position is liquidatable
    require!(
        is_liquidatable(
            position.collateral,
            unrealized_pnl,
            notional,
            config.maintenance_margin_bps
        ),
        PredictionPerpsError::PositionNotLiquidatable
    );

    // Calculate equity (collateral + pnl)
    let equity = calc_equity(position.collateral, unrealized_pnl);

    // Calculate fees
    let (liquidator_fee, insurance_fee) = if equity > 0 {
        calc_liquidation_fees(
            equity as u64,
            config.liquidation_fee_bps,
            config.insurance_fund_fee_bps,
        )
    } else {
        (0u64, 0u64)
    };

    // Calculate remaining collateral for position owner
    let remaining_for_owner = if equity > 0 {
        (equity as u64)
            .saturating_sub(liquidator_fee)
            .saturating_sub(insurance_fee)
    } else {
        0
    };

    // Calculate bad debt (if position is underwater)
    let bad_debt = if equity < 0 { (-equity) as u64 } else { 0 };

    // Handle bad debt from insurance fund
    let insurance_payout = if bad_debt > 0 {
        let payout = insurance_fund.calculate_payout(bad_debt);
        if payout > 0 {
            insurance_fund.balance = insurance_fund.balance.saturating_sub(payout);
            insurance_fund.total_payouts = insurance_fund
                .total_payouts
                .saturating_add(payout as u128);
            insurance_fund.total_payout_count = insurance_fund.total_payout_count.saturating_add(1);
            insurance_fund.last_payout_at = clock.unix_timestamp;
            if payout > insurance_fund.largest_payout {
                insurance_fund.largest_payout = payout;
            }
        }
        payout
    } else {
        0
    };

    // Seeds for vault transfer
    let market_index_bytes = market.market_index.to_le_bytes();
    let vault_seeds = &[
        Market::VAULT_SEED,
        market_index_bytes.as_ref(),
        &[market.vault_bump],
    ];
    let signer_seeds = &[&vault_seeds[..]];

    // Pay liquidator fee
    if liquidator_fee > 0 {
        let transfer_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.market_vault.to_account_info(),
                to: ctx.accounts.liquidator_collateral.to_account_info(),
                authority: ctx.accounts.market_vault.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(transfer_ctx, liquidator_fee)?;
    }

    // Pay insurance fund fee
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

        // Update insurance fund balance
        insurance_fund.balance = insurance_fund.balance.saturating_add(insurance_fee);
        insurance_fund.total_deposits = insurance_fund
            .total_deposits
            .saturating_add(insurance_fee as u128);
    }

    // Return remaining to position owner
    if remaining_for_owner > 0 {
        let transfer_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.market_vault.to_account_info(),
                to: ctx.accounts.owner_collateral.to_account_info(),
                authority: ctx.accounts.market_vault.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(transfer_ctx, remaining_for_owner)?;
    }

    // Update market state
    match position.side {
        PositionSide::Long => {
            market.total_long_size = market.total_long_size.saturating_sub(position.size);
            market.total_long_collateral = market
                .total_long_collateral
                .saturating_sub(position.collateral);
        }
        PositionSide::Short => {
            market.total_short_size = market.total_short_size.saturating_sub(position.size);
            market.total_short_collateral = market
                .total_short_collateral
                .saturating_sub(position.collateral);
        }
    }
    market.open_interest = market.open_interest.saturating_sub(position.size);
    market.position_count = market.position_count.saturating_sub(1);

    emit!(PositionLiquidated {
        owner: position.owner,
        market: market.key(),
        liquidator: ctx.accounts.liquidator.key(),
        side: position.side,
        size: position.size,
        liquidation_price: current_price,
        collateral_returned: remaining_for_owner,
        liquidator_fee,
        insurance_payout,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Position liquidated: size={}, equity={}, liquidator_fee={}, bad_debt={}",
        position.size,
        equity,
        liquidator_fee,
        bad_debt
    );

    // Clear position (will be closed by Anchor)
    position.size = 0;
    position.collateral = 0;

    Ok(())
}

#[derive(Accounts)]
pub struct Liquidate<'info> {
    /// Liquidator (keeper bot or anyone)
    #[account(mut)]
    pub liquidator: Signer<'info>,

    /// Position owner (for returning remaining collateral)
    /// CHECK: Just a destination for remaining funds
    pub owner: UncheckedAccount<'info>,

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

    /// Position to liquidate
    #[account(
        mut,
        has_one = market @ PredictionPerpsError::InvalidParameter,
        constraint = position.owner == owner.key() @ PredictionPerpsError::InvalidParameter,
        close = liquidator
    )]
    pub position: Box<Account<'info, Position>>,

    /// Insurance fund
    #[account(
        mut,
        seeds = [InsuranceFund::SEED_PREFIX],
        bump = insurance_fund.bump
    )]
    pub insurance_fund: Box<Account<'info, InsuranceFund>>,

    /// Insurance fund vault
    #[account(
        mut,
        seeds = [InsuranceFund::VAULT_SEED],
        bump = insurance_fund.vault_bump
    )]
    pub insurance_vault: InterfaceAccount<'info, TokenAccount>,

    /// Market vault
    #[account(
        mut,
        seeds = [Market::VAULT_SEED, market.market_index.to_le_bytes().as_ref()],
        bump = market.vault_bump
    )]
    pub market_vault: InterfaceAccount<'info, TokenAccount>,

    /// Liquidator's collateral account (receives fee)
    #[account(
        mut,
        constraint = liquidator_collateral.mint == config.collateral_mint @ PredictionPerpsError::InvalidCollateralMint
    )]
    pub liquidator_collateral: InterfaceAccount<'info, TokenAccount>,

    /// Owner's collateral account (receives remaining)
    #[account(
        mut,
        constraint = owner_collateral.mint == config.collateral_mint @ PredictionPerpsError::InvalidCollateralMint
    )]
    pub owner_collateral: InterfaceAccount<'info, TokenAccount>,

    /// Token program
    pub token_program: Program<'info, Token>,

    /// System program
    pub system_program: Program<'info, System>,
}
