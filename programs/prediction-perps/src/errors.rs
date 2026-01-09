use anchor_lang::prelude::*;

#[error_code]
pub enum PredictionPerpsError {
    // General errors
    #[msg("Unauthorized access")]
    Unauthorized,
    #[msg("Invalid parameter")]
    InvalidParameter,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Protocol is paused")]
    ProtocolPaused,

    // Market errors
    #[msg("Market not found")]
    MarketNotFound,
    #[msg("Market is not active")]
    MarketNotActive,
    #[msg("Market is expired")]
    MarketExpired,
    #[msg("Market not expired yet")]
    MarketNotExpired,
    #[msg("Market already settled")]
    MarketAlreadySettled,
    #[msg("Market not settled")]
    MarketNotSettled,
    #[msg("Invalid market status")]
    InvalidMarketStatus,
    #[msg("Max open interest exceeded")]
    MaxOpenInterestExceeded,

    // Position errors
    #[msg("Position not found")]
    PositionNotFound,
    #[msg("Position already exists")]
    PositionAlreadyExists,
    #[msg("Invalid position side")]
    InvalidPositionSide,
    #[msg("Position size too small")]
    PositionSizeTooSmall,
    #[msg("Position size exceeds limit")]
    PositionSizeExceedsLimit,
    #[msg("Invalid leverage")]
    InvalidLeverage,
    #[msg("Leverage exceeds maximum")]
    LeverageExceedsMax,

    // Margin errors
    #[msg("Insufficient margin")]
    InsufficientMargin,
    #[msg("Insufficient collateral")]
    InsufficientCollateral,
    #[msg("Withdrawal exceeds available")]
    WithdrawalExceedsAvailable,
    #[msg("Below maintenance margin")]
    BelowMaintenanceMargin,
    #[msg("Cannot remove margin below maintenance")]
    CannotRemoveMarginBelowMaintenance,

    // Liquidation errors
    #[msg("Position not liquidatable")]
    PositionNotLiquidatable,
    #[msg("Position is healthy")]
    PositionIsHealthy,
    #[msg("Insurance fund depleted")]
    InsuranceFundDepleted,
    #[msg("ADL not triggered")]
    AdlNotTriggered,

    // Oracle errors
    #[msg("Invalid oracle")]
    InvalidOracle,
    #[msg("Stale price")]
    StalePrice,
    #[msg("No oracle available")]
    NoOracleAvailable,
    #[msg("Invalid price")]
    InvalidPrice,

    // Trading errors
    #[msg("Slippage exceeded")]
    SlippageExceeded,
    #[msg("Invalid collateral mint")]
    InvalidCollateralMint,

    // Settlement errors
    #[msg("Invalid settlement price")]
    InvalidSettlementPrice,
    #[msg("Settlement already claimed")]
    SettlementAlreadyClaimed,
}
