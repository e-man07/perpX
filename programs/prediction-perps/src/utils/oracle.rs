use anchor_lang::prelude::*;

use crate::errors::PredictionPerpsError;

/// Oracle type supported by the protocol
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Default, Debug)]
pub enum OracleType {
    #[default]
    Admin, // Admin-set prices (default for MVP)
    External, // Placeholder for future Pyth/Switchboard integration
}

/// Maximum staleness for oracle prices (in seconds)
pub const DEFAULT_MAX_STALENESS: i64 = 60;

/// Oracle configuration for a market
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Default)]
pub struct OracleConfig {
    /// Primary oracle type
    pub oracle_type: OracleType,
    /// Maximum price staleness in seconds
    pub max_staleness: i64,
    /// Maximum confidence interval in bps
    pub max_confidence_bps: u16,
    /// Last price update timestamp
    pub last_update: i64,
    /// Last known price (for fallback)
    pub last_price: u64,
}

impl OracleConfig {
    pub const LEN: usize = 1 + // oracle_type
        8 +  // max_staleness
        2 +  // max_confidence_bps
        8 +  // last_update
        8;   // last_price

    pub fn new(oracle_type: OracleType, max_staleness: i64, max_confidence_bps: u16) -> Self {
        Self {
            oracle_type,
            max_staleness,
            max_confidence_bps,
            last_update: 0,
            last_price: 50, // Default to 50c (neutral)
        }
    }
}

/// Get mark price from oracle configuration
/// For MVP, uses admin-set prices stored in market.mark_price
/// Future: Will integrate with Pyth/Switchboard oracles
pub fn get_mark_price_with_fallback(
    _oracle_account: Option<&AccountInfo>,
    oracle_config: &OracleConfig,
) -> Result<u64> {
    // For now, use admin-set prices from oracle_config
    match oracle_config.oracle_type {
        OracleType::Admin => {
            // Admin-set prices are stored in last_price
            if oracle_config.last_price > 0 {
                Ok(oracle_config.last_price)
            } else {
                Ok(50) // Default to 50c (neutral)
            }
        }
        OracleType::External => {
            // Placeholder for future oracle integration
            // For now, fallback to last_price
            if oracle_config.last_price > 0 {
                Ok(oracle_config.last_price)
            } else {
                Err(error!(PredictionPerpsError::NoOracleAvailable))
            }
        }
    }
}

/// Validate that a settlement price is valid (0 or 100 for YES/NO markets)
pub fn validate_settlement_price(price: u64) -> Result<()> {
    if price != 0 && price != 100 {
        return Err(error!(PredictionPerpsError::InvalidSettlementPrice));
    }
    Ok(())
}

/// Price bounds check for trading
pub fn validate_price_bounds(price: u64) -> Result<()> {
    if price > 100 {
        return Err(error!(PredictionPerpsError::InvalidPrice));
    }
    Ok(())
}

/// Check if price is stale based on config
pub fn is_price_stale(oracle_config: &OracleConfig, current_time: i64) -> bool {
    if oracle_config.last_update == 0 {
        return true;
    }
    current_time - oracle_config.last_update > oracle_config.max_staleness
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_oracle_config_new() {
        let config = OracleConfig::new(OracleType::Admin, 60, 500);
        assert_eq!(config.oracle_type, OracleType::Admin);
        assert_eq!(config.max_staleness, 60);
        assert_eq!(config.max_confidence_bps, 500);
        assert_eq!(config.last_price, 50);
    }

    #[test]
    fn test_validate_settlement_price() {
        assert!(validate_settlement_price(0).is_ok());
        assert!(validate_settlement_price(100).is_ok());
        assert!(validate_settlement_price(50).is_err());
        assert!(validate_settlement_price(101).is_err());
    }

    #[test]
    fn test_validate_price_bounds() {
        assert!(validate_price_bounds(0).is_ok());
        assert!(validate_price_bounds(50).is_ok());
        assert!(validate_price_bounds(100).is_ok());
        assert!(validate_price_bounds(101).is_err());
    }

    #[test]
    fn test_is_price_stale() {
        let mut config = OracleConfig::new(OracleType::Admin, 60, 500);
        config.last_update = 100;

        // Not stale if within window
        assert!(!is_price_stale(&config, 150));

        // Stale if outside window
        assert!(is_price_stale(&config, 200));

        // Stale if never updated
        config.last_update = 0;
        assert!(is_price_stale(&config, 100));
    }
}
