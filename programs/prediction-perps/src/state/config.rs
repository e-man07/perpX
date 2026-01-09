use anchor_lang::prelude::*;

/// Global protocol configuration account (PDA)
/// Seeds: ["global_config"]
#[account]
pub struct GlobalConfig {
    /// Admin authority (multisig recommended for production)
    pub authority: Pubkey,
    /// Treasury account for protocol fees
    pub treasury: Pubkey,
    /// Insurance fund PDA
    pub insurance_fund: Pubkey,
    /// Collateral token mint (USDC)
    pub collateral_mint: Pubkey,

    // Fee configuration (in basis points, 1 bp = 0.01%)
    /// Taker fee (e.g., 10 = 0.1%)
    pub taker_fee_bps: u16,
    /// Maker fee (can be negative for rebates)
    pub maker_fee_bps: i16,
    /// Liquidation fee paid to liquidator (e.g., 500 = 5%)
    pub liquidation_fee_bps: u16,
    /// Percentage of fees directed to insurance fund (e.g., 1000 = 10%)
    pub insurance_fund_fee_bps: u16,

    // Risk parameters
    /// Maximum leverage allowed globally (e.g., 40)
    pub max_leverage: u8,
    /// Initial margin requirement in bps (e.g., 250 = 2.5%)
    pub initial_margin_bps: u16,
    /// Maintenance margin requirement in bps (e.g., 125 = 1.25%)
    pub maintenance_margin_bps: u16,
    /// Liquidation threshold in bps
    pub liquidation_threshold_bps: u16,

    // Protocol state
    /// Total number of markets created
    pub total_markets: u32,
    /// Total trading volume (in collateral decimals)
    pub total_volume: u128,
    /// Emergency pause flag
    pub paused: bool,
    /// PDA bump seed
    pub bump: u8,

    /// Reserved space for future upgrades
    pub _reserved: [u8; 128],
}

impl GlobalConfig {
    pub const LEN: usize = 8 + // discriminator
        32 + // authority
        32 + // treasury
        32 + // insurance_fund
        32 + // collateral_mint
        2 +  // taker_fee_bps
        2 +  // maker_fee_bps (i16)
        2 +  // liquidation_fee_bps
        2 +  // insurance_fund_fee_bps
        1 +  // max_leverage
        2 +  // initial_margin_bps
        2 +  // maintenance_margin_bps
        2 +  // liquidation_threshold_bps
        4 +  // total_markets
        16 + // total_volume
        1 +  // paused
        1 +  // bump
        128; // reserved

    pub const SEED_PREFIX: &'static [u8] = b"global_config";
}
