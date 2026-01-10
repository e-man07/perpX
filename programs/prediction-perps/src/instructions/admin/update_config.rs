use anchor_lang::prelude::*;

use crate::errors::PredictionPerpsError;
use crate::state::GlobalConfig;

/// Parameters for updating protocol configuration
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct UpdateConfigParams {
    /// New taker fee (None = keep current)
    pub taker_fee_bps: Option<u16>,
    /// New maker fee (None = keep current)
    pub maker_fee_bps: Option<i16>,
    /// New liquidation fee (None = keep current)
    pub liquidation_fee_bps: Option<u16>,
    /// New insurance fund fee (None = keep current)
    pub insurance_fund_fee_bps: Option<u16>,
    /// New max leverage (None = keep current)
    pub max_leverage: Option<u8>,
    /// New initial margin (None = keep current)
    pub initial_margin_bps: Option<u16>,
    /// New maintenance margin (None = keep current)
    pub maintenance_margin_bps: Option<u16>,
    /// New liquidation threshold (None = keep current)
    pub liquidation_threshold_bps: Option<u16>,
    /// Pause/unpause protocol (None = keep current)
    pub paused: Option<bool>,
}

/// Update protocol configuration
pub fn update_config(ctx: Context<UpdateConfig>, params: UpdateConfigParams) -> Result<()> {
    let config = &mut ctx.accounts.config;

    // Update taker fee
    if let Some(fee) = params.taker_fee_bps {
        require!(fee <= 1000, PredictionPerpsError::InvalidParameter); // Max 10%
        config.taker_fee_bps = fee;
    }

    // Update maker fee
    if let Some(fee) = params.maker_fee_bps {
        require!(
            fee >= -500 && fee <= 1000, // Allow rebates up to 5%
            PredictionPerpsError::InvalidParameter
        );
        config.maker_fee_bps = fee;
    }

    // Update liquidation fee
    if let Some(fee) = params.liquidation_fee_bps {
        require!(fee <= 2000, PredictionPerpsError::InvalidParameter); // Max 20%
        config.liquidation_fee_bps = fee;
    }

    // Update insurance fund fee
    if let Some(fee) = params.insurance_fund_fee_bps {
        require!(fee <= 5000, PredictionPerpsError::InvalidParameter); // Max 50%
        config.insurance_fund_fee_bps = fee;
    }

    // Update max leverage
    if let Some(leverage) = params.max_leverage {
        require!(
            leverage > 0 && leverage <= 50,
            PredictionPerpsError::InvalidParameter
        );
        config.max_leverage = leverage;
    }

    // Update margin requirements (validate relationship)
    let new_initial = params.initial_margin_bps.unwrap_or(config.initial_margin_bps);
    let new_maintenance = params
        .maintenance_margin_bps
        .unwrap_or(config.maintenance_margin_bps);
    let new_liquidation = params
        .liquidation_threshold_bps
        .unwrap_or(config.liquidation_threshold_bps);

    require!(
        new_maintenance < new_initial,
        PredictionPerpsError::InvalidParameter
    );
    require!(
        new_liquidation <= new_maintenance,
        PredictionPerpsError::InvalidParameter
    );

    if params.initial_margin_bps.is_some() {
        config.initial_margin_bps = new_initial;
    }
    if params.maintenance_margin_bps.is_some() {
        config.maintenance_margin_bps = new_maintenance;
    }
    if params.liquidation_threshold_bps.is_some() {
        config.liquidation_threshold_bps = new_liquidation;
    }

    // Update paused state
    if let Some(paused) = params.paused {
        config.paused = paused;
        msg!("Protocol paused state: {}", paused);
    }

    emit!(ConfigUpdated {
        authority: ctx.accounts.authority.key(),
        taker_fee_bps: config.taker_fee_bps,
        max_leverage: config.max_leverage,
        paused: config.paused,
        timestamp: Clock::get()?.unix_timestamp,
    });

    msg!("Protocol configuration updated");
    Ok(())
}

/// Transfer protocol authority to a new address
pub fn transfer_authority(ctx: Context<TransferAuthority>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    let old_authority = config.authority;
    config.authority = ctx.accounts.new_authority.key();

    emit!(AuthorityTransferred {
        old_authority,
        new_authority: config.authority,
        timestamp: Clock::get()?.unix_timestamp,
    });

    msg!(
        "Authority transferred from {} to {}",
        old_authority,
        config.authority
    );
    Ok(())
}

/// Update treasury address
pub fn update_treasury(ctx: Context<UpdateTreasury>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    let old_treasury = config.treasury;
    config.treasury = ctx.accounts.new_treasury.key();

    msg!(
        "Treasury updated from {} to {}",
        old_treasury,
        config.treasury
    );
    Ok(())
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    /// Protocol authority
    pub authority: Signer<'info>,

    /// Global configuration
    #[account(
        mut,
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump,
        has_one = authority @ PredictionPerpsError::Unauthorized
    )]
    pub config: Box<Account<'info, GlobalConfig>>,
}

#[derive(Accounts)]
pub struct TransferAuthority<'info> {
    /// Current protocol authority
    pub authority: Signer<'info>,

    /// New authority
    /// CHECK: New authority pubkey to transfer to
    pub new_authority: UncheckedAccount<'info>,

    /// Global configuration
    #[account(
        mut,
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump,
        has_one = authority @ PredictionPerpsError::Unauthorized
    )]
    pub config: Box<Account<'info, GlobalConfig>>,
}

#[derive(Accounts)]
pub struct UpdateTreasury<'info> {
    /// Protocol authority
    pub authority: Signer<'info>,

    /// New treasury
    /// CHECK: New treasury address
    pub new_treasury: UncheckedAccount<'info>,

    /// Global configuration
    #[account(
        mut,
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump,
        has_one = authority @ PredictionPerpsError::Unauthorized
    )]
    pub config: Box<Account<'info, GlobalConfig>>,
}

/// Event emitted when config is updated
#[event]
pub struct ConfigUpdated {
    pub authority: Pubkey,
    pub taker_fee_bps: u16,
    pub max_leverage: u8,
    pub paused: bool,
    pub timestamp: i64,
}

/// Event emitted when authority is transferred
#[event]
pub struct AuthorityTransferred {
    pub old_authority: Pubkey,
    pub new_authority: Pubkey,
    pub timestamp: i64,
}
