use anchor_lang::prelude::*;

use crate::errors::PredictionPerpsError;
use crate::state::{GlobalConfig, Market, MarketStatus};
use crate::utils::validate_settlement_price;

/// Settle an expired market with final outcome
pub fn settle_market(ctx: Context<SettleMarket>, settlement_price: u64) -> Result<()> {
    let clock = Clock::get()?;
    let market = &mut ctx.accounts.market;

    // Validate market status
    require!(
        market.status == MarketStatus::Expired || market.status == MarketStatus::Active,
        PredictionPerpsError::InvalidMarketStatus
    );

    // Validate market has expired
    require!(
        clock.unix_timestamp >= market.expiry_timestamp,
        PredictionPerpsError::MarketNotExpired
    );

    // Validate settlement delay has passed
    require!(
        clock.unix_timestamp >= market.expiry_timestamp + market.settlement_delay,
        PredictionPerpsError::MarketNotExpired
    );

    // Validate market not already settled
    require!(!market.is_settled, PredictionPerpsError::MarketAlreadySettled);

    // Validate settlement price (must be 0 or 100 for YES/NO markets)
    validate_settlement_price(settlement_price)?;

    // Update market state
    market.settlement_price = settlement_price;
    market.is_settled = true;
    market.status = MarketStatus::Settled;
    market.settlement_source = ctx.accounts.authority.key();
    market.mark_price = settlement_price;
    market.index_price = settlement_price;

    emit!(MarketSettled {
        market: market.key(),
        market_index: market.market_index,
        settlement_price,
        settlement_source: ctx.accounts.authority.key(),
        total_long_size: market.total_long_size,
        total_short_size: market.total_short_size,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Market {} settled at {} ({})",
        market.market_index,
        settlement_price,
        if settlement_price == 100 { "YES" } else { "NO" }
    );
    Ok(())
}

/// Pause a market (emergency function)
pub fn pause_market(ctx: Context<PauseMarket>) -> Result<()> {
    let market = &mut ctx.accounts.market;

    require!(
        market.status == MarketStatus::Active,
        PredictionPerpsError::InvalidMarketStatus
    );

    market.status = MarketStatus::Paused;

    emit!(MarketPaused {
        market: market.key(),
        market_index: market.market_index,
        timestamp: Clock::get()?.unix_timestamp,
    });

    msg!("Market {} paused", market.market_index);
    Ok(())
}

/// Unpause a market
pub fn unpause_market(ctx: Context<PauseMarket>) -> Result<()> {
    let market = &mut ctx.accounts.market;
    let clock = Clock::get()?;

    require!(
        market.status == MarketStatus::Paused,
        PredictionPerpsError::InvalidMarketStatus
    );

    // Can't unpause if expired
    require!(
        clock.unix_timestamp < market.expiry_timestamp,
        PredictionPerpsError::MarketExpired
    );

    market.status = MarketStatus::Active;

    msg!("Market {} unpaused", market.market_index);
    Ok(())
}

/// Mark market as expired (called by keeper or anyone after expiry)
pub fn expire_market(ctx: Context<ExpireMarket>) -> Result<()> {
    let clock = Clock::get()?;
    let market = &mut ctx.accounts.market;

    require!(
        market.status == MarketStatus::Active,
        PredictionPerpsError::InvalidMarketStatus
    );

    require!(
        clock.unix_timestamp >= market.expiry_timestamp,
        PredictionPerpsError::MarketNotExpired
    );

    market.status = MarketStatus::Expired;

    emit!(MarketExpired {
        market: market.key(),
        market_index: market.market_index,
        expiry_timestamp: market.expiry_timestamp,
        open_interest: market.open_interest,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Market {} marked as expired",
        market.market_index
    );
    Ok(())
}

#[derive(Accounts)]
pub struct SettleMarket<'info> {
    /// Protocol authority (or oracle in production)
    pub authority: Signer<'info>,

    /// Global configuration
    #[account(
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump,
        has_one = authority @ PredictionPerpsError::Unauthorized
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// Market to settle
    #[account(
        mut,
        has_one = config @ PredictionPerpsError::InvalidParameter
    )]
    pub market: Box<Account<'info, Market>>,
}

#[derive(Accounts)]
pub struct PauseMarket<'info> {
    /// Protocol authority
    pub authority: Signer<'info>,

    /// Global configuration
    #[account(
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump,
        has_one = authority @ PredictionPerpsError::Unauthorized
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// Market to pause/unpause
    #[account(
        mut,
        has_one = config @ PredictionPerpsError::InvalidParameter
    )]
    pub market: Box<Account<'info, Market>>,
}

#[derive(Accounts)]
pub struct ExpireMarket<'info> {
    /// Anyone can call this after expiry
    pub caller: Signer<'info>,

    /// Market to expire
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
}

/// Event emitted when market is settled
#[event]
pub struct MarketSettled {
    pub market: Pubkey,
    pub market_index: u32,
    pub settlement_price: u64,
    pub settlement_source: Pubkey,
    pub total_long_size: u64,
    pub total_short_size: u64,
    pub timestamp: i64,
}

/// Event emitted when market is paused
#[event]
pub struct MarketPaused {
    pub market: Pubkey,
    pub market_index: u32,
    pub timestamp: i64,
}

/// Event emitted when market expires
#[event]
pub struct MarketExpired {
    pub market: Pubkey,
    pub market_index: u32,
    pub expiry_timestamp: i64,
    pub open_interest: u64,
    pub timestamp: i64,
}
