use anchor_lang::prelude::*;

use crate::errors::PredictionPerpsError;
use crate::state::{Market, MarketStatus};

/// Crank market expiry - marks market as expired when past expiry timestamp
/// Can be called by anyone (keeper bot) to trigger expiry state transition
pub fn crank_expiry(ctx: Context<CrankExpiry>) -> Result<()> {
    let clock = Clock::get()?;
    let market = &mut ctx.accounts.market;

    // Verify market is active
    require!(
        market.status == MarketStatus::Active,
        PredictionPerpsError::InvalidMarketStatus
    );

    // Verify market has expired
    require!(
        clock.unix_timestamp >= market.expiry_timestamp,
        PredictionPerpsError::MarketNotExpired
    );

    // Update market status
    market.status = MarketStatus::Expired;

    emit!(MarketExpiryCranked {
        market: market.key(),
        market_index: market.market_index,
        expiry_timestamp: market.expiry_timestamp,
        crank_timestamp: clock.unix_timestamp,
        open_interest: market.open_interest,
        keeper: ctx.accounts.keeper.key(),
    });

    msg!(
        "Market {} expired. OI: {}, Positions: {}",
        market.market_index,
        market.open_interest,
        market.position_count
    );

    Ok(())
}

#[derive(Accounts)]
pub struct CrankExpiry<'info> {
    /// Keeper (anyone can call)
    pub keeper: Signer<'info>,

    /// Market to crank
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
}

/// Event emitted when market expiry is cranked
#[event]
pub struct MarketExpiryCranked {
    pub market: Pubkey,
    pub market_index: u32,
    pub expiry_timestamp: i64,
    pub crank_timestamp: i64,
    pub open_interest: u64,
    pub keeper: Pubkey,
}
