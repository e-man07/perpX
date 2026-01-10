use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};
use anchor_spl::token_interface::TokenAccount;


use crate::errors::PredictionPerpsError;
use crate::state::{GlobalConfig, Market, MarketStatus, Position, PositionSide};
use crate::utils::calc_settlement_pnl;

/// Claim settlement payout for a position after market is settled
pub fn claim_settlement(ctx: Context<ClaimSettlement>) -> Result<()> {
    let clock = Clock::get()?;
    let market = &mut ctx.accounts.market;
    let position = &mut ctx.accounts.position;

    // Verify market is settled
    require!(
        market.status == MarketStatus::Settled && market.is_settled,
        PredictionPerpsError::MarketNotSettled
    );

    // Verify position is open
    require!(position.is_open(), PredictionPerpsError::PositionNotFound);

    // Calculate settlement PnL
    let settlement_pnl = calc_settlement_pnl(
        &position.side,
        position.size,
        position.entry_price,
        market.settlement_price,
    );

    // Calculate total payout (collateral + PnL)
    let payout = if settlement_pnl >= 0 {
        position.collateral.saturating_add(settlement_pnl as u64)
    } else {
        let loss = (-settlement_pnl) as u64;
        position.collateral.saturating_sub(loss)
    };

    // Transfer payout to user
    if payout > 0 {
        let market_index_bytes = market.market_index.to_le_bytes();
        let vault_seeds = &[
            Market::VAULT_SEED,
            market_index_bytes.as_ref(),
            &[market.vault_bump],
        ];
        let signer_seeds = &[&vault_seeds[..]];

        let transfer_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.market_vault.to_account_info(),
                to: ctx.accounts.user_collateral.to_account_info(),
                authority: ctx.accounts.market_vault.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(transfer_ctx, payout)?;
    }

    // Update market state
    match position.side {
        PositionSide::Long => {
            market.total_long_size = market.total_long_size.saturating_sub(position.size);
            market.total_long_collateral = market
                .total_long_collateral
                .saturating_sub(position.collateral);
        }
        PositionSide::Short => {
            market.total_short_size = market.total_short_size.saturating_sub(position.size);
            market.total_short_collateral = market
                .total_short_collateral
                .saturating_sub(position.collateral);
        }
    }
    market.open_interest = market.open_interest.saturating_sub(position.size);
    market.position_count = market.position_count.saturating_sub(1);

    emit!(SettlementClaimed {
        owner: position.owner,
        market: market.key(),
        side: position.side,
        size: position.size,
        entry_price: position.entry_price,
        settlement_price: market.settlement_price,
        collateral: position.collateral,
        pnl: settlement_pnl,
        payout,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Settlement claimed: {} {} at {}c, settled at {}c ({}), PnL={}, payout={}",
        if position.side == PositionSide::Long {
            "LONG"
        } else {
            "SHORT"
        },
        position.size,
        position.entry_price,
        market.settlement_price,
        if market.settlement_price == 100 {
            "YES"
        } else {
            "NO"
        },
        settlement_pnl,
        payout
    );

    // Clear position (will be closed by Anchor)
    position.size = 0;
    position.collateral = 0;

    Ok(())
}

#[derive(Accounts)]
pub struct ClaimSettlement<'info> {
    /// Position owner
    #[account(mut)]
    pub owner: Signer<'info>,

    /// Global configuration
    #[account(
        seeds = [GlobalConfig::SEED_PREFIX],
        bump = config.bump
    )]
    pub config: Box<Account<'info, GlobalConfig>>,

    /// Market (must be settled)
    #[account(
        mut,
        has_one = config @ PredictionPerpsError::InvalidParameter
    )]
    pub market: Box<Account<'info, Market>>,

    /// Position to claim
    #[account(
        mut,
        seeds = [Position::SEED_PREFIX, market.key().as_ref(), owner.key().as_ref()],
        bump = position.bump,
        has_one = owner @ PredictionPerpsError::Unauthorized,
        has_one = market @ PredictionPerpsError::InvalidParameter,
        close = owner
    )]
    pub position: Box<Account<'info, Position>>,

    /// User's collateral token account
    #[account(
        mut,
        constraint = user_collateral.mint == config.collateral_mint @ PredictionPerpsError::InvalidCollateralMint
    )]
    pub user_collateral: InterfaceAccount<'info, TokenAccount>,

    /// Market vault
    #[account(
        mut,
        seeds = [Market::VAULT_SEED, market.market_index.to_le_bytes().as_ref()],
        bump = market.vault_bump
    )]
    pub market_vault: InterfaceAccount<'info, TokenAccount>,

    /// Token program
    pub token_program: Program<'info, Token>,

    /// System program
    pub system_program: Program<'info, System>,
}

/// Event emitted when settlement is claimed
#[event]
pub struct SettlementClaimed {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub side: PositionSide,
    pub size: u64,
    pub entry_price: u64,
    pub settlement_price: u64,
    pub collateral: u64,
    pub pnl: i64,
    pub payout: u64,
    pub timestamp: i64,
}
