use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};
use anchor_spl::token_interface::TokenAccount;


use crate::errors::PredictionPerpsError;
use crate::state::{
    AdlTriggered, GlobalConfig, InsuranceFund, Market, Position, PositionSide,
};
use crate::utils::{calc_realized_pnl, calc_unrealized_pnl};

/// Auto-deleverage profitable counterparty positions when insurance fund is depleted
/// This is the last resort to cover bad debt when a position goes bankrupt
pub fn auto_deleverage(ctx: Context<AutoDeleverage>) -> Result<()> {
    let clock = Clock::get()?;
    let _config = &ctx.accounts.config;
    let market = &mut ctx.accounts.market;
    let insurance_fund = &ctx.accounts.insurance_fund;
    let bankrupt_position = &mut ctx.accounts.bankrupt_position;
    let counterparty_position = &mut ctx.accounts.counterparty_position;

    // Verify insurance fund is depleted or insufficient
    require!(
        insurance_fund.balance == 0,
        PredictionPerpsError::AdlNotTriggered
    );

    // Verify bankrupt position is underwater
    let current_price = market.mark_price;
    let bankrupt_pnl = calc_unrealized_pnl(
        &bankrupt_position.side,
        bankrupt_position.size,
        bankrupt_position.entry_price,
        current_price,
    );
    let bankrupt_equity = bankrupt_position.collateral as i64 + bankrupt_pnl;
    require!(
        bankrupt_equity < 0,
        PredictionPerpsError::PositionIsHealthy
    );

    // Verify counterparty is on opposite side
    require!(
        counterparty_position.side != bankrupt_position.side,
        PredictionPerpsError::InvalidPositionSide
    );

    // Verify counterparty has profit (is a valid ADL target)
    let counterparty_pnl = calc_unrealized_pnl(
        &counterparty_position.side,
        counterparty_position.size,
        counterparty_position.entry_price,
        current_price,
    );
    require!(counterparty_pnl > 0, PredictionPerpsError::InvalidParameter);

    // Calculate deficit to cover
    let deficit = (-bankrupt_equity) as u64;

    // Calculate how much to deleverage from counterparty
    // Proportional to the deficit relative to counterparty's profit
    let counterparty_profit = counterparty_pnl as u64;
    let deleverage_ratio = if deficit < counterparty_profit {
        deficit * 10000 / counterparty_profit
    } else {
        10000 // Full deleverage
    };

    // Calculate size to close on counterparty
    let size_to_close =
        (counterparty_position.size as u128 * deleverage_ratio as u128 / 10000) as u64;
    let size_to_close = size_to_close.max(1).min(counterparty_position.size);

    // Calculate PnL for the closed portion
    let counterparty_close_pnl = calc_realized_pnl(
        &counterparty_position.side,
        size_to_close,
        counterparty_position.entry_price,
        current_price,
    );

    // Calculate collateral to return proportionally
    let counterparty_collateral_return = (counterparty_position.collateral as u128
        * size_to_close as u128
        / counterparty_position.size as u128) as u64;

    // Reduce counterparty's profit by the deficit amount (socialized loss)
    let actual_pnl = counterparty_close_pnl.saturating_sub(deficit as i64);
    let payout = counterparty_collateral_return.saturating_add(actual_pnl.max(0) as u64);

    // Transfer payout to counterparty
    if payout > 0 {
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
                to: ctx.accounts.counterparty_collateral.to_account_info(),
                authority: ctx.accounts.market_vault.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(transfer_ctx, payout)?;
    }

    // Update counterparty position
    if size_to_close >= counterparty_position.size {
        // Full close
        counterparty_position.size = 0;
        counterparty_position.collateral = 0;
        market.position_count = market.position_count.saturating_sub(1);
    } else {
        // Partial close
        counterparty_position.size = counterparty_position.size.saturating_sub(size_to_close);
        counterparty_position.collateral = counterparty_position
            .collateral
            .saturating_sub(counterparty_collateral_return);
        counterparty_position.realized_pnl = counterparty_position
            .realized_pnl
            .saturating_add(actual_pnl);
        counterparty_position.last_updated_at = clock.unix_timestamp;
    }

    // Close bankrupt position
    let bankrupt_size = bankrupt_position.size;
    bankrupt_position.size = 0;
    bankrupt_position.collateral = 0;

    // Update market totals
    match bankrupt_position.side {
        PositionSide::Long => {
            market.total_long_size = market.total_long_size.saturating_sub(bankrupt_size);
        }
        PositionSide::Short => {
            market.total_short_size = market.total_short_size.saturating_sub(bankrupt_size);
        }
    }
    match counterparty_position.side {
        PositionSide::Long => {
            market.total_long_size = market.total_long_size.saturating_sub(size_to_close);
            market.total_long_collateral = market
                .total_long_collateral
                .saturating_sub(counterparty_collateral_return);
        }
        PositionSide::Short => {
            market.total_short_size = market.total_short_size.saturating_sub(size_to_close);
            market.total_short_collateral = market
                .total_short_collateral
                .saturating_sub(counterparty_collateral_return);
        }
    }
    market.open_interest = market
        .open_interest
        .saturating_sub(bankrupt_size)
        .saturating_sub(size_to_close);
    market.position_count = market.position_count.saturating_sub(1); // For bankrupt

    emit!(AdlTriggered {
        market: market.key(),
        bankrupt_position: bankrupt_position.key(),
        deficit,
        positions_affected: 1,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "ADL executed: deficit={}, counterparty_loss={}, size_closed={}",
        deficit,
        counterparty_close_pnl.saturating_sub(actual_pnl),
        size_to_close
    );

    Ok(())
}

#[derive(Accounts)]
pub struct AutoDeleverage<'info> {
    /// Keeper or anyone triggering ADL
    #[account(mut)]
    pub keeper: Signer<'info>,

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

    /// Bankrupt position (underwater)
    #[account(
        mut,
        has_one = market @ PredictionPerpsError::InvalidParameter,
        close = keeper
    )]
    pub bankrupt_position: Box<Account<'info, Position>>,

    /// Counterparty position (profitable, opposite side)
    #[account(
        mut,
        has_one = market @ PredictionPerpsError::InvalidParameter
    )]
    pub counterparty_position: Box<Account<'info, Position>>,

    /// Insurance fund (must be empty for ADL to trigger)
    #[account(
        seeds = [InsuranceFund::SEED_PREFIX],
        bump = insurance_fund.bump
    )]
    pub insurance_fund: Box<Account<'info, InsuranceFund>>,

    /// Market vault
    #[account(
        mut,
        seeds = [Market::VAULT_SEED, market.market_index.to_le_bytes().as_ref()],
        bump = market.vault_bump
    )]
    pub market_vault: InterfaceAccount<'info, TokenAccount>,

    /// Counterparty's collateral account
    #[account(
        mut,
        constraint = counterparty_collateral.mint == config.collateral_mint @ PredictionPerpsError::InvalidCollateralMint
    )]
    pub counterparty_collateral: InterfaceAccount<'info, TokenAccount>,

    /// Token program
    pub token_program: Program<'info, Token>,

    /// System program
    pub system_program: Program<'info, System>,
}
