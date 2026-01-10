use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token};
use anchor_spl::token_interface::TokenAccount;

use crate::errors::PredictionPerpsError;
use crate::state::{GlobalConfig, InsuranceFund};

/// Parameters for initializing the protocol
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitializeProtocolParams {
    /// Taker fee in basis points (e.g., 10 = 0.1%)
    pub taker_fee_bps: u16,
    /// Maker fee in basis points (can be negative for rebates)
    pub maker_fee_bps: i16,
    /// Liquidation fee paid to liquidator in bps
    pub liquidation_fee_bps: u16,
    /// Percentage of fees to insurance fund in bps
    pub insurance_fund_fee_bps: u16,
    /// Maximum leverage allowed (e.g., 40)
    pub max_leverage: u8,
    /// Initial margin requirement in bps
    pub initial_margin_bps: u16,
    /// Maintenance margin requirement in bps
    pub maintenance_margin_bps: u16,
    /// Liquidation threshold in bps
    pub liquidation_threshold_bps: u16,
}

/// Initialize the protocol global configuration (Step 1)
pub fn initialize_config(
    ctx: Context<InitializeConfig>,
    params: InitializeProtocolParams,
) -> Result<()> {
    // Validate parameters
    require!(
        params.max_leverage > 0 && params.max_leverage <= 40,
        PredictionPerpsError::InvalidParameter
    );
    require!(
        params.taker_fee_bps <= 1000, // Max 10%
        PredictionPerpsError::InvalidParameter
    );
    require!(
        params.maintenance_margin_bps < params.initial_margin_bps,
        PredictionPerpsError::InvalidParameter
    );
    require!(
        params.liquidation_threshold_bps <= params.maintenance_margin_bps,
        PredictionPerpsError::InvalidParameter
    );

    // Initialize global config
    let config = &mut ctx.accounts.config;
    config.authority = ctx.accounts.authority.key();
    config.treasury = ctx.accounts.treasury.key();
    config.insurance_fund = Pubkey::default(); // Will be set in step 2
    config.collateral_mint = ctx.accounts.collateral_mint.key();
    config.taker_fee_bps = params.taker_fee_bps;
    config.maker_fee_bps = params.maker_fee_bps;
    config.liquidation_fee_bps = params.liquidation_fee_bps;
    config.insurance_fund_fee_bps = params.insurance_fund_fee_bps;
    config.max_leverage = params.max_leverage;
    config.initial_margin_bps = params.initial_margin_bps;
    config.maintenance_margin_bps = params.maintenance_margin_bps;
    config.liquidation_threshold_bps = params.liquidation_threshold_bps;
    config.total_markets = 0;
    config.total_volume = 0;
    config.paused = false;
    config.bump = ctx.bumps.config;

    msg!("Config initialized with max leverage: {}", params.max_leverage);
    Ok(())
}

/// Initialize the insurance fund (Step 2)
pub fn initialize_insurance_fund(ctx: Context<InitializeInsuranceFund>) -> Result<()> {
    // Update config with insurance fund reference
    let config = &mut ctx.accounts.config;
    config.insurance_fund = ctx.accounts.insurance_fund.key();

    // Initialize insurance fund
    let insurance_fund = &mut ctx.accounts.insurance_fund;
    insurance_fund.config = config.key();
    insurance_fund.vault = ctx.accounts.insurance_vault.key();
    insurance_fund.vault_bump = ctx.bumps.insurance_vault;
    insurance_fund.balance = 0;
    insurance_fund.total_deposits = 0;
    insurance_fund.total_withdrawals = 0;
    insurance_fund.total_payouts = 0;
    insurance_fund.last_payout_at = 0;
    insurance_fund.total_payout_count = 0;
    insurance_fund.largest_payout = 0;
    insurance_fund.bump = ctx.bumps.insurance_fund;

    msg!("Insurance fund initialized");
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    /// Protocol authority (admin)
    #[account(mut)]
    pub authority: Signer<'info>,

    /// Global configuration account (PDA)
    #[account(
        init,
        payer = authority,
        space = GlobalConfig::LEN,
        seeds = [GlobalConfig::SEED_PREFIX],
        bump
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// Treasury account for protocol fees
    /// CHECK: This is just a destination account for fees
    pub treasury: UncheckedAccount<'info>,

    /// Collateral token mint (USDC)
    pub collateral_mint: Account<'info, Mint>,

    /// System program
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitializeInsuranceFund<'info> {
    /// Protocol authority (admin)
    #[account(mut)]
    pub authority: Signer<'info>,

    /// Global configuration (must exist)
    #[account(
        mut,
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump,
        has_one = authority @ PredictionPerpsError::Unauthorized
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// Insurance fund account (PDA)
    #[account(
        init,
        payer = authority,
        space = InsuranceFund::LEN,
        seeds = [InsuranceFund::SEED_PREFIX],
        bump
    )]
    pub insurance_fund: Box<Account<'info, InsuranceFund>>,

    /// Insurance fund vault token account
    #[account(
        init,
        payer = authority,
        token::mint = collateral_mint,
        token::authority = insurance_vault,
        seeds = [InsuranceFund::VAULT_SEED],
        bump
    )]
    pub insurance_vault: InterfaceAccount<'info, TokenAccount>,

    /// Collateral token mint
    #[account(address = config.collateral_mint)]
    pub collateral_mint: Account<'info, Mint>,

    /// System program
    pub system_program: Program<'info, System>,

    /// Token program
    pub token_program: Program<'info, Token>,

    /// Rent sysvar
    pub rent: Sysvar<'info, Rent>,
}

/// Event emitted when protocol is initialized
#[event]
pub struct ProtocolInitialized {
    pub authority: Pubkey,
    pub treasury: Pubkey,
    pub collateral_mint: Pubkey,
    pub max_leverage: u8,
    pub taker_fee_bps: u16,
    pub timestamp: i64,
}
