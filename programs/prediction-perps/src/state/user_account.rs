use anchor_lang::prelude::*;

/// User account for cross-margin trading (PDA per user)
/// Seeds: ["user_account", owner.key()]
#[account]
pub struct UserAccount {
    /// Account owner
    pub owner: Pubkey,
    /// Delegated authority (can be different for delegated trading)
    pub authority: Pubkey,

    // Cross-margin collateral
    /// Total deposited collateral
    pub collateral_balance: u64,
    /// Collateral locked in open positions
    pub locked_collateral: u64,

    // Position tracking
    /// Number of open positions
    pub position_count: u32,
    /// Maximum positions allowed
    pub max_positions: u32,

    // PnL tracking
    /// Total unrealized PnL across all positions
    pub total_unrealized_pnl: i64,
    /// Cumulative realized PnL
    pub total_realized_pnl: i64,

    // Risk metrics
    /// Account-level margin ratio (bps)
    pub account_margin_ratio: u64,
    /// Total notional exposure
    pub total_notional: u64,

    // Statistics
    /// Total trading volume
    pub total_volume: u128,
    /// Total fees paid
    pub total_fees_paid: u64,
    /// Number of times liquidated
    pub liquidation_count: u32,
    /// Number of trades executed
    pub trade_count: u64,

    // Timestamps
    /// Account creation time
    pub created_at: i64,
    /// Last trading activity
    pub last_activity: i64,

    /// PDA bump seed
    pub bump: u8,

    /// Reserved for future use
    pub _reserved: [u8; 32],
}

impl UserAccount {
    pub const LEN: usize = 8 +   // discriminator
        32 +  // owner
        32 +  // authority
        8 +   // collateral_balance
        8 +   // locked_collateral
        4 +   // position_count
        4 +   // max_positions
        8 +   // total_unrealized_pnl
        8 +   // total_realized_pnl
        8 +   // account_margin_ratio
        8 +   // total_notional
        16 +  // total_volume
        8 +   // total_fees_paid
        4 +   // liquidation_count
        8 +   // trade_count
        8 +   // created_at
        8 +   // last_activity
        1 +   // bump
        32;   // reserved

    pub const SEED_PREFIX: &'static [u8] = b"user_account";
    pub const DEFAULT_MAX_POSITIONS: u32 = 10;

    /// Calculate available collateral for new positions
    pub fn available_collateral(&self) -> u64 {
        // Available = balance - locked + unrealized_pnl (if positive)
        let base = self.collateral_balance.saturating_sub(self.locked_collateral);
        if self.total_unrealized_pnl > 0 {
            base.saturating_add(self.total_unrealized_pnl as u64)
        } else {
            base.saturating_sub((-self.total_unrealized_pnl) as u64)
        }
    }

    /// Check if account can open a new position
    pub fn can_open_position(&self) -> bool {
        self.position_count < self.max_positions
    }

    /// Calculate account equity
    pub fn equity(&self) -> i64 {
        self.collateral_balance as i64 + self.total_unrealized_pnl
    }
}

/// Event emitted when a user account is created
#[event]
pub struct UserAccountCreated {
    pub owner: Pubkey,
    pub authority: Pubkey,
    pub timestamp: i64,
}

/// Event emitted when collateral is deposited
#[event]
pub struct CollateralDeposited {
    pub owner: Pubkey,
    pub amount: u64,
    pub new_balance: u64,
    pub timestamp: i64,
}

/// Event emitted when collateral is withdrawn
#[event]
pub struct CollateralWithdrawn {
    pub owner: Pubkey,
    pub amount: u64,
    pub new_balance: u64,
    pub timestamp: i64,
}
