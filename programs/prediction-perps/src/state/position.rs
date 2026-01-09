use anchor_lang::prelude::*;

/// Position direction
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Default)]
pub enum PositionSide {
    #[default]
    Long,
    Short,
}

/// Margin mode for position collateral
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Default)]
pub enum MarginMode {
    /// Position has its own isolated collateral
    #[default]
    Isolated,
    /// Shares collateral with other positions via UserAccount
    Cross,
}

/// Position account (PDA per user per market)
/// Seeds: ["position", market.key(), owner.key()]
#[account]
pub struct Position {
    /// Position owner
    pub owner: Pubkey,
    /// Market this position is in
    pub market: Pubkey,
    /// UserAccount for cross-margin (None for isolated)
    pub user_account: Pubkey,
    /// Whether user_account is set
    pub has_user_account: bool,

    // Position details
    /// Long or Short
    pub side: PositionSide,
    /// Position size in contracts
    pub size: u64,
    /// Average entry price (cents, 0-100)
    pub entry_price: u64,
    /// Leverage multiplier (1-40)
    pub leverage: u8,
    /// Isolated or Cross margin mode
    pub margin_mode: MarginMode,

    // Collateral (for isolated margin)
    /// Deposited collateral (in token decimals)
    pub collateral: u64,

    // PnL tracking
    /// Current unrealized PnL
    pub unrealized_pnl: i64,
    /// Cumulative realized PnL
    pub realized_pnl: i64,
    /// Total trading fees paid
    pub total_fees_paid: u64,

    // Risk metrics
    /// Price at which position gets liquidated
    pub liquidation_price: u64,
    /// Last calculated margin ratio (bps)
    pub last_margin_ratio: u64,

    // Timestamps
    /// When position was opened
    pub opened_at: i64,
    /// Last update timestamp
    pub last_updated_at: i64,

    /// PDA bump seed
    pub bump: u8,

    /// Reserved for future use
    pub _reserved: [u8; 32],
}

impl Position {
    pub const LEN: usize = 8 +   // discriminator
        32 +  // owner
        32 +  // market
        32 +  // user_account
        1 +   // has_user_account
        1 +   // side
        8 +   // size
        8 +   // entry_price
        1 +   // leverage
        1 +   // margin_mode
        8 +   // collateral
        8 +   // unrealized_pnl
        8 +   // realized_pnl
        8 +   // total_fees_paid
        8 +   // liquidation_price
        8 +   // last_margin_ratio
        8 +   // opened_at
        8 +   // last_updated_at
        1 +   // bump
        32;   // reserved

    pub const SEED_PREFIX: &'static [u8] = b"position";

    /// Check if position is open (has size)
    pub fn is_open(&self) -> bool {
        self.size > 0
    }

    /// Check if position is isolated margin
    pub fn is_isolated(&self) -> bool {
        self.margin_mode == MarginMode::Isolated
    }

    /// Calculate notional value
    pub fn notional_value(&self, price: u64) -> u64 {
        // size * price / 100 (price is in cents)
        self.size.saturating_mul(price) / 100
    }
}

/// Event emitted when a position is opened
#[event]
pub struct PositionOpened {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub side: PositionSide,
    pub size: u64,
    pub entry_price: u64,
    pub leverage: u8,
    pub collateral: u64,
    pub liquidation_price: u64,
    pub timestamp: i64,
}

/// Event emitted when a position is closed
#[event]
pub struct PositionClosed {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub side: PositionSide,
    pub size: u64,
    pub entry_price: u64,
    pub exit_price: u64,
    pub realized_pnl: i64,
    pub fees_paid: u64,
    pub timestamp: i64,
}

/// Event emitted when a position is liquidated
#[event]
pub struct PositionLiquidated {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub liquidator: Pubkey,
    pub side: PositionSide,
    pub size: u64,
    pub liquidation_price: u64,
    pub collateral_returned: u64,
    pub liquidator_fee: u64,
    pub insurance_payout: u64,
    pub timestamp: i64,
}
