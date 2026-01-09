use anchor_lang::prelude::*;

/// Market category for prediction markets
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Default)]
pub enum MarketCategory {
    #[default]
    FedRates,
    Election,
    Crypto,
    Sports,
    Economics,
    Weather,
    Custom,
}

/// Market status lifecycle
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Default)]
pub enum MarketStatus {
    /// Being set up
    #[default]
    Initializing,
    /// Open for trading
    Active,
    /// Temporarily halted
    Paused,
    /// Past expiry, awaiting settlement
    Expired,
    /// Settlement in progress
    Settling,
    /// Final price determined, claims open
    Settled,
}

/// Market account (PDA per prediction market)
/// Seeds: ["market", market_index.to_le_bytes()]
#[account]
pub struct Market {
    /// Reference to global config
    pub config: Pubkey,
    /// Unique market index
    pub market_index: u32,

    // Market identification
    /// Kalshi ticker (e.g., "FED-25JAN-T5.00")
    pub market_id: [u8; 32],
    /// Market category
    pub category: MarketCategory,
    /// Human-readable title (stored as fixed bytes)
    pub title: [u8; 64],

    // Timing
    /// Market creation timestamp
    pub created_at: i64,
    /// Forced expiry timestamp
    pub expiry_timestamp: i64,
    /// Buffer after expiry for settlement (seconds)
    pub settlement_delay: i64,

    // Market state
    /// Current market status
    pub status: MarketStatus,
    /// Settlement price: 0 (NO) or 100 (YES) in cents
    pub settlement_price: u64,
    /// Whether settlement price is set
    pub is_settled: bool,
    /// Oracle that provided settlement (if any)
    pub settlement_source: Pubkey,

    // Position tracking
    /// Total long position size (contracts)
    pub total_long_size: u64,
    /// Total short position size (contracts)
    pub total_short_size: u64,
    /// Total collateral backing long positions
    pub total_long_collateral: u64,
    /// Total collateral backing short positions
    pub total_short_collateral: u64,
    /// Current open interest
    pub open_interest: u64,

    // Price tracking
    /// Last traded price (cents 0-100)
    pub last_price: u64,
    /// Oracle mark price for liquidations
    pub mark_price: u64,
    /// Underlying Kalshi/index price
    pub index_price: u64,

    // Market-specific risk params
    /// Override global max leverage (None = use global)
    pub max_leverage_override: u8,
    /// Whether max_leverage_override is set
    pub has_leverage_override: bool,
    /// Per-user position limit (contracts)
    pub max_position_size: u64,
    /// Total OI limit for this market
    pub max_open_interest: u64,

    // Vault
    /// Collateral vault token account
    pub vault: Pubkey,
    /// Vault PDA bump
    pub vault_bump: u8,
    /// Market PDA bump
    pub bump: u8,

    /// Number of active positions
    pub position_count: u32,

    /// Reserved for future use
    pub _reserved: [u8; 64],
}

impl Market {
    pub const LEN: usize = 8 +   // discriminator
        32 +  // config
        4 +   // market_index
        32 +  // market_id
        1 +   // category
        64 +  // title
        8 +   // created_at
        8 +   // expiry_timestamp
        8 +   // settlement_delay
        1 +   // status
        8 +   // settlement_price
        1 +   // is_settled
        32 +  // settlement_source
        8 +   // total_long_size
        8 +   // total_short_size
        8 +   // total_long_collateral
        8 +   // total_short_collateral
        8 +   // open_interest
        8 +   // last_price
        8 +   // mark_price
        8 +   // index_price
        1 +   // max_leverage_override
        1 +   // has_leverage_override
        8 +   // max_position_size
        8 +   // max_open_interest
        32 +  // vault
        1 +   // vault_bump
        1 +   // bump
        4 +   // position_count
        64;   // reserved

    pub const SEED_PREFIX: &'static [u8] = b"market";
    pub const VAULT_SEED: &'static [u8] = b"market_vault";

    /// Get effective max leverage for this market
    pub fn get_max_leverage(&self, global_max: u8) -> u8 {
        if self.has_leverage_override {
            self.max_leverage_override
        } else {
            global_max
        }
    }

    /// Check if market is tradeable
    pub fn is_tradeable(&self) -> bool {
        self.status == MarketStatus::Active
    }

    /// Check if market has expired
    pub fn is_expired(&self, current_time: i64) -> bool {
        current_time >= self.expiry_timestamp
    }

    /// Check if market can be settled
    pub fn can_settle(&self, current_time: i64) -> bool {
        current_time >= self.expiry_timestamp + self.settlement_delay
            && self.status != MarketStatus::Settled
    }

    /// Get market_id as string slice (trimmed)
    pub fn get_market_id(&self) -> &[u8] {
        let end = self.market_id.iter().position(|&b| b == 0).unwrap_or(32);
        &self.market_id[..end]
    }
}
