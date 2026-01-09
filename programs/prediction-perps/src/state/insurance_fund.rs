use anchor_lang::prelude::*;

/// Insurance fund account (PDA)
/// Seeds: ["insurance_fund"]
#[account]
pub struct InsuranceFund {
    /// Reference to global config
    pub config: Pubkey,
    /// Token vault holding insurance funds
    pub vault: Pubkey,
    /// Vault PDA bump
    pub vault_bump: u8,

    // Fund state
    /// Current balance
    pub balance: u64,
    /// Total deposits over lifetime
    pub total_deposits: u128,
    /// Total withdrawals over lifetime
    pub total_withdrawals: u128,
    /// Total paid out for bad debt
    pub total_payouts: u128,

    // Statistics
    /// Last payout timestamp
    pub last_payout_at: i64,
    /// Total number of payouts
    pub total_payout_count: u32,
    /// Largest single payout
    pub largest_payout: u64,

    /// PDA bump seed
    pub bump: u8,

    /// Reserved for future use
    pub _reserved: [u8; 64],
}

impl InsuranceFund {
    pub const LEN: usize = 8 +   // discriminator
        32 +  // config
        32 +  // vault
        1 +   // vault_bump
        8 +   // balance
        16 +  // total_deposits
        16 +  // total_withdrawals
        16 +  // total_payouts
        8 +   // last_payout_at
        4 +   // total_payout_count
        8 +   // largest_payout
        1 +   // bump
        64;   // reserved

    pub const SEED_PREFIX: &'static [u8] = b"insurance_fund";
    pub const VAULT_SEED: &'static [u8] = b"insurance_vault";

    /// Check if fund can cover a bad debt amount
    pub fn can_cover(&self, amount: u64) -> bool {
        self.balance >= amount
    }

    /// Calculate payout (may be partial if fund is low)
    pub fn calculate_payout(&self, requested: u64) -> u64 {
        requested.min(self.balance)
    }
}

/// Event emitted when insurance fund receives deposit
#[event]
pub struct InsuranceFundDeposit {
    pub depositor: Pubkey,
    pub amount: u64,
    pub new_balance: u64,
    pub timestamp: i64,
}

/// Event emitted when insurance fund pays out bad debt
#[event]
pub struct InsuranceFundPayout {
    pub market: Pubkey,
    pub position_owner: Pubkey,
    pub amount: u64,
    pub remaining_balance: u64,
    pub timestamp: i64,
}

/// Event emitted when ADL is triggered due to insufficient insurance
#[event]
pub struct AdlTriggered {
    pub market: Pubkey,
    pub bankrupt_position: Pubkey,
    pub deficit: u64,
    pub positions_affected: u32,
    pub timestamp: i64,
}
