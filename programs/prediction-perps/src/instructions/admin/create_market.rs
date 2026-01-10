use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token};
use anchor_spl::token_interface::TokenAccount;

use crate::errors::PredictionPerpsError;
use crate::state::{GlobalConfig, Market, MarketCategory, MarketStatus};

/// Parameters for creating a new prediction market
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateMarketParams {
    /// Kalshi ticker (e.g., "FED-25JAN-T5.00")
    pub market_id: String,
    /// Market category
    pub category: MarketCategory,
    /// Human-readable title
    pub title: String,
    /// Forced expiry timestamp (Unix seconds)
    pub expiry_timestamp: i64,
    /// Settlement delay after expiry (seconds)
    pub settlement_delay: i64,
    /// Override max leverage (None = use global)
    pub max_leverage_override: Option<u8>,
    /// Per-user position limit (contracts)
    pub max_position_size: u64,
    /// Total open interest limit
    pub max_open_interest: u64,
    /// Initial mark price (cents 0-100)
    pub initial_price: u64,
}

/// Create a new prediction market
pub fn create_market(ctx: Context<CreateMarket>, params: CreateMarketParams) -> Result<()> {
    let config = &ctx.accounts.config;
    let clock = Clock::get()?;

    // Validate protocol is not paused
    require!(!config.paused, PredictionPerpsError::ProtocolPaused);

    // Validate expiry is in the future
    require!(
        params.expiry_timestamp > clock.unix_timestamp,
        PredictionPerpsError::InvalidParameter
    );

    // Validate settlement delay
    require!(
        params.settlement_delay >= 0 && params.settlement_delay <= 86400 * 7, // Max 7 days
        PredictionPerpsError::InvalidParameter
    );

    // Validate leverage override if provided
    if let Some(leverage) = params.max_leverage_override {
        require!(
            leverage > 0 && leverage <= config.max_leverage,
            PredictionPerpsError::InvalidLeverage
        );
    }

    // Validate initial price
    require!(
        params.initial_price <= 100,
        PredictionPerpsError::InvalidPrice
    );

    // Validate market_id length
    require!(
        params.market_id.len() <= 32,
        PredictionPerpsError::InvalidParameter
    );

    // Validate title length
    require!(
        params.title.len() <= 48,
        PredictionPerpsError::InvalidParameter
    );

    // Get market index
    let market_index = config.total_markets;

    // Initialize market account
    let market = &mut ctx.accounts.market;
    market.config = config.key();
    market.market_index = market_index;

    // Copy market_id
    let mut market_id_bytes = [0u8; 32];
    let id_bytes = params.market_id.as_bytes();
    market_id_bytes[..id_bytes.len()].copy_from_slice(id_bytes);
    market.market_id = market_id_bytes;

    // Copy title
    let mut title_bytes = [0u8; 48];
    let title_bytes_src = params.title.as_bytes();
    title_bytes[..title_bytes_src.len()].copy_from_slice(title_bytes_src);
    market.title = title_bytes;

    market.category = params.category;
    market.created_at = clock.unix_timestamp;
    market.expiry_timestamp = params.expiry_timestamp;
    market.settlement_delay = params.settlement_delay;
    market.status = MarketStatus::Active;
    market.settlement_price = 0;
    market.is_settled = false;
    market.settlement_source = Pubkey::default();
    market.total_long_size = 0;
    market.total_short_size = 0;
    market.total_long_collateral = 0;
    market.total_short_collateral = 0;
    market.open_interest = 0;
    market.last_price = params.initial_price;
    market.mark_price = params.initial_price;
    market.index_price = params.initial_price;

    // Set leverage override
    if let Some(leverage) = params.max_leverage_override {
        market.max_leverage_override = leverage;
        market.has_leverage_override = true;
    } else {
        market.max_leverage_override = 0;
        market.has_leverage_override = false;
    }

    market.max_position_size = params.max_position_size;
    market.max_open_interest = params.max_open_interest;
    market.vault = ctx.accounts.market_vault.key();
    market.vault_bump = ctx.bumps.market_vault;
    market.bump = ctx.bumps.market;
    market.position_count = 0;

    // Increment total markets in config
    let config_mut = &mut ctx.accounts.config;
    config_mut.total_markets = config_mut.total_markets.checked_add(1).unwrap();

    emit!(MarketCreated {
        market: market.key(),
        market_index,
        market_id: params.market_id,
        category: params.category,
        expiry_timestamp: params.expiry_timestamp,
        max_position_size: params.max_position_size,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Market created: index={}, expiry={}",
        market_index,
        params.expiry_timestamp
    );
    Ok(())
}

#[derive(Accounts)]
#[instruction(params: CreateMarketParams)]
pub struct CreateMarket<'info> {
    /// Protocol authority
    #[account(mut)]
    pub authority: Signer<'info>,

    /// Global configuration
    #[account(
        mut,
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump,
        has_one = authority @ PredictionPerpsError::Unauthorized
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// New market account
    #[account(
        init,
        payer = authority,
        space = Market::LEN,
        seeds = [Market::SEED_PREFIX, config.total_markets.to_le_bytes().as_ref()],
        bump
    )]
    pub market: Box<Account<'info, Market>>,

    /// Market collateral vault
    #[account(
        init,
        payer = authority,
        token::mint = collateral_mint,
        token::authority = market_vault,
        seeds = [Market::VAULT_SEED, config.total_markets.to_le_bytes().as_ref()],
        bump
    )]
    pub market_vault: InterfaceAccount<'info, TokenAccount>,

    /// Collateral mint
    #[account(address = config.collateral_mint)]
    pub collateral_mint: Account<'info, Mint>,

    /// System program
    pub system_program: Program<'info, System>,

    /// Token program
    pub token_program: Program<'info, Token>,

    /// Rent sysvar
    pub rent: Sysvar<'info, Rent>,
}

/// Event emitted when a market is created
#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub market_index: u32,
    pub market_id: String,
    pub category: MarketCategory,
    pub expiry_timestamp: i64,
    pub max_position_size: u64,
    pub timestamp: i64,
}
