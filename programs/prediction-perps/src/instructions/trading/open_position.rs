use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};
use anchor_spl::token_interface::TokenAccount;

use crate::errors::PredictionPerpsError;
use crate::state::{
    GlobalConfig, MarginMode, Market, MarketStatus, Position, PositionOpened, PositionSide,
    UserAccount,
};
use crate::utils::{
    calc_initial_margin_usdc, calc_liquidation_price, calc_notional_usdc, validate_price_bounds,
};

/// Parameters for opening a position
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct OpenPositionParams {
    /// Long or Short
    pub side: PositionSide,
    /// Number of contracts
    pub size: u64,
    /// Leverage multiplier (1-40)
    pub leverage: u8,
    /// Isolated or Cross margin mode
    pub margin_mode: MarginMode,
    /// Current market price (from oracle/frontend) - used as entry price
    pub price: u64,
    /// Max price for longs (slippage protection)
    pub max_price: Option<u64>,
    /// Min price for shorts (slippage protection)
    pub min_price: Option<u64>,
    /// Collateral amount for isolated margin (USDC base units)
    pub collateral: u64,
}

/// Open a new leveraged position
pub fn open_position(ctx: Context<OpenPosition>, params: OpenPositionParams) -> Result<()> {
    let clock = Clock::get()?;
    let config = &ctx.accounts.config;
    let market = &mut ctx.accounts.market;

    // Validate protocol not paused
    require!(!config.paused, PredictionPerpsError::ProtocolPaused);

    // Validate market is active
    require!(
        market.status == MarketStatus::Active,
        PredictionPerpsError::MarketNotActive
    );

    // Validate market not expired
    require!(
        clock.unix_timestamp < market.expiry_timestamp,
        PredictionPerpsError::MarketExpired
    );

    // Validate size
    require!(params.size > 0, PredictionPerpsError::PositionSizeTooSmall);
    require!(
        params.size <= market.max_position_size,
        PredictionPerpsError::PositionSizeExceedsLimit
    );

    // Validate leverage
    let max_leverage = market.get_max_leverage(config.max_leverage);
    require!(
        params.leverage > 0 && params.leverage <= max_leverage,
        PredictionPerpsError::LeverageExceedsMax
    );

    // Use price from params (passed from frontend/oracle)
    // This allows positions to open at the actual market price
    let current_price = params.price;
    validate_price_bounds(current_price)?;

    // Update market's mark price to reflect latest trade
    market.mark_price = current_price;

    // Slippage protection
    if let Some(max) = params.max_price {
        if params.side == PositionSide::Long {
            require!(current_price <= max, PredictionPerpsError::SlippageExceeded);
        }
    }
    if let Some(min) = params.min_price {
        if params.side == PositionSide::Short {
            require!(current_price >= min, PredictionPerpsError::SlippageExceeded);
        }
    }

    // Check open interest limits
    let new_oi = market.open_interest.saturating_add(params.size);
    require!(
        new_oi <= market.max_open_interest,
        PredictionPerpsError::MaxOpenInterestExceeded
    );

    // Calculate required margin
    let required_margin = calc_initial_margin_usdc(params.size, current_price, params.leverage);
    require!(
        params.collateral >= required_margin,
        PredictionPerpsError::InsufficientMargin
    );

    // Calculate notional value
    let notional = calc_notional_usdc(params.size, current_price);

    // Calculate liquidation price
    let liquidation_price = calc_liquidation_price(
        &params.side,
        current_price,
        params.collateral,
        params.size,
        config.maintenance_margin_bps,
    );

    // Transfer collateral from user to market vault
    let transfer_ctx = CpiContext::new(
        ctx.accounts.token_program.to_account_info(),
        Transfer {
            from: ctx.accounts.user_collateral.to_account_info(),
            to: ctx.accounts.market_vault.to_account_info(),
            authority: ctx.accounts.owner.to_account_info(),
        },
    );
    token::transfer(transfer_ctx, params.collateral)?;

    // Initialize position account
    let position = &mut ctx.accounts.position;
    position.owner = ctx.accounts.owner.key();
    position.market = market.key();
    position.user_account = Pubkey::default();
    position.has_user_account = false;
    position.side = params.side;
    position.size = params.size;
    position.entry_price = current_price;
    position.leverage = params.leverage;
    position.margin_mode = params.margin_mode;
    position.collateral = params.collateral;
    position.unrealized_pnl = 0;
    position.realized_pnl = 0;
    position.total_fees_paid = 0;
    position.liquidation_price = liquidation_price;
    position.last_margin_ratio = 10000; // 100% at entry
    position.opened_at = clock.unix_timestamp;
    position.last_updated_at = clock.unix_timestamp;
    position.bump = ctx.bumps.position;

    // Update market state
    match params.side {
        PositionSide::Long => {
            market.total_long_size = market.total_long_size.saturating_add(params.size);
            market.total_long_collateral = market
                .total_long_collateral
                .saturating_add(params.collateral);
        }
        PositionSide::Short => {
            market.total_short_size = market.total_short_size.saturating_add(params.size);
            market.total_short_collateral = market
                .total_short_collateral
                .saturating_add(params.collateral);
        }
    }
    market.open_interest = new_oi;
    market.position_count = market.position_count.saturating_add(1);
    market.last_price = current_price;

    // Update global volume
    let config_mut = &mut ctx.accounts.config;
    config_mut.total_volume = config_mut.total_volume.saturating_add(notional as u128);

    emit!(PositionOpened {
        owner: position.owner,
        market: market.key(),
        side: params.side,
        size: params.size,
        entry_price: current_price,
        leverage: params.leverage,
        collateral: params.collateral,
        liquidation_price,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Position opened: {} {} contracts at {}c, {}x leverage",
        if params.side == PositionSide::Long {
            "LONG"
        } else {
            "SHORT"
        },
        params.size,
        current_price,
        params.leverage
    );

    Ok(())
}

#[derive(Accounts)]
#[instruction(params: OpenPositionParams)]
pub struct OpenPosition<'info> {
    /// Position owner
    #[account(mut)]
    pub owner: Signer<'info>,

    /// Global configuration
    #[account(
        mut,
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// Market to trade
    #[account(
        mut,
        has_one = config @ PredictionPerpsError::InvalidParameter
    )]
    pub market: Box<Account<'info, Market>>,

    /// New position account (PDA)
    #[account(
        init,
        payer = owner,
        space = Position::LEN,
        seeds = [Position::SEED_PREFIX, market.key().as_ref(), owner.key().as_ref()],
        bump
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

    /// Optional user account for cross-margin
    pub user_account: Option<Account<'info, UserAccount>>,

    /// Token program
    pub token_program: Program<'info, Token>,

    /// System program
    pub system_program: Program<'info, System>,
}
