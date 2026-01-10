use anchor_lang::prelude::*;

pub mod errors;
pub mod instructions;
pub mod state;
pub mod utils;

use instructions::*;

declare_id!("C5aeAdDofqXDwf39wPz21DXajvgu993UeghATenu9xyN");

#[program]
pub mod prediction_perps {
    use super::*;

    // ============== Admin Instructions ==============

    /// Initialize the protocol global configuration (Step 1)
    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        params: InitializeProtocolParams,
    ) -> Result<()> {
        instructions::admin::initialize::initialize_config(ctx, params)
    }

    /// Initialize the insurance fund (Step 2)
    pub fn initialize_insurance_fund(ctx: Context<InitializeInsuranceFund>) -> Result<()> {
        instructions::admin::initialize::initialize_insurance_fund(ctx)
    }

    /// Create a new prediction market
    pub fn create_market(ctx: Context<CreateMarket>, params: CreateMarketParams) -> Result<()> {
        instructions::admin::create_market::create_market(ctx, params)
    }

    /// Update protocol configuration
    pub fn update_config(ctx: Context<UpdateConfig>, params: UpdateConfigParams) -> Result<()> {
        instructions::admin::update_config::update_config(ctx, params)
    }

    /// Transfer protocol authority
    pub fn transfer_authority(ctx: Context<TransferAuthority>) -> Result<()> {
        instructions::admin::update_config::transfer_authority(ctx)
    }

    /// Update treasury address
    pub fn update_treasury(ctx: Context<UpdateTreasury>) -> Result<()> {
        instructions::admin::update_config::update_treasury(ctx)
    }

    /// Settle an expired market
    pub fn settle_market(ctx: Context<SettleMarket>, settlement_price: u64) -> Result<()> {
        instructions::admin::settle_market::settle_market(ctx, settlement_price)
    }

    /// Pause a market (emergency)
    pub fn pause_market(ctx: Context<PauseMarket>) -> Result<()> {
        instructions::admin::settle_market::pause_market(ctx)
    }

    /// Unpause a market
    pub fn unpause_market(ctx: Context<PauseMarket>) -> Result<()> {
        instructions::admin::settle_market::unpause_market(ctx)
    }

    /// Mark market as expired
    pub fn expire_market(ctx: Context<ExpireMarket>) -> Result<()> {
        instructions::admin::settle_market::expire_market(ctx)
    }

    // ============== Trading Instructions ==============

    /// Open a new leveraged position
    pub fn open_position(ctx: Context<OpenPosition>, params: OpenPositionParams) -> Result<()> {
        instructions::trading::open_position::open_position(ctx, params)
    }

    /// Close a position (full or partial)
    pub fn close_position(ctx: Context<ClosePosition>, params: ClosePositionParams) -> Result<()> {
        instructions::trading::close_position::close_position(ctx, params)
    }

    /// Add margin to a position
    pub fn add_margin(ctx: Context<AddMargin>, amount: u64) -> Result<()> {
        instructions::trading::add_margin::add_margin(ctx, amount)
    }

    /// Remove excess margin from a position
    pub fn remove_margin(ctx: Context<RemoveMargin>, amount: u64) -> Result<()> {
        instructions::trading::remove_margin::remove_margin(ctx, amount)
    }

    // ============== Liquidation Instructions ==============

    /// Liquidate an underwater position
    pub fn liquidate(ctx: Context<Liquidate>) -> Result<()> {
        instructions::liquidation::liquidate::liquidate(ctx)
    }

    /// Auto-deleverage when insurance fund is depleted
    pub fn auto_deleverage(ctx: Context<AutoDeleverage>) -> Result<()> {
        instructions::liquidation::adl::auto_deleverage(ctx)
    }

    // ============== Settlement Instructions ==============

    /// Claim settlement payout after market settles
    pub fn claim_settlement(ctx: Context<ClaimSettlement>) -> Result<()> {
        instructions::settlement::claim::claim_settlement(ctx)
    }

    // ============== Keeper Instructions ==============

    /// Crank market expiry
    pub fn crank_expiry(ctx: Context<CrankExpiry>) -> Result<()> {
        instructions::keeper::crank_expiry::crank_expiry(ctx)
    }

    /// Check if position needs liquidation
    pub fn check_liquidation(ctx: Context<CheckLiquidation>) -> Result<LiquidationStatus> {
        instructions::keeper::crank_liquidation::check_liquidation(ctx)
    }

    /// Update mark price from oracle
    pub fn update_mark_price(ctx: Context<UpdateMarkPrice>, new_price: u64) -> Result<()> {
        instructions::keeper::crank_liquidation::update_mark_price(ctx, new_price)
    }
}
