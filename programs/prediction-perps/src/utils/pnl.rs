use crate::state::PositionSide;
use crate::utils::margin::COLLATERAL_DECIMALS;

/// Calculate unrealized PnL for a position
/// side: Long or Short
/// size: number of contracts
/// entry_price: average entry price in cents
/// current_price: current mark price in cents
/// Returns: PnL in USDC base units (signed)
pub fn calc_unrealized_pnl(
    side: &PositionSide,
    size: u64,
    entry_price: u64,
    current_price: u64,
) -> i64 {
    if size == 0 {
        return 0;
    }

    // Price difference in cents
    let price_diff = current_price as i64 - entry_price as i64;

    // PnL = price_diff * size / 100 (cents to dollars)
    // Then convert to USDC base units
    let raw_pnl = price_diff * (size as i64) / 100;
    let pnl_usdc = raw_pnl * (COLLATERAL_DECIMALS as i64);

    match side {
        PositionSide::Long => pnl_usdc,
        PositionSide::Short => -pnl_usdc,
    }
}

/// Calculate realized PnL when closing a position
/// side: Long or Short
/// size: number of contracts being closed
/// entry_price: average entry price in cents
/// exit_price: closing price in cents
/// Returns: realized PnL in USDC base units (signed)
pub fn calc_realized_pnl(
    side: &PositionSide,
    size: u64,
    entry_price: u64,
    exit_price: u64,
) -> i64 {
    calc_unrealized_pnl(side, size, entry_price, exit_price)
}

/// Calculate settlement PnL for a prediction market
/// side: Long or Short
/// size: number of contracts
/// entry_price: average entry price in cents
/// settlement_price: final settlement (0 for NO, 100 for YES) in cents
/// Returns: settlement PnL in USDC base units (signed)
pub fn calc_settlement_pnl(
    side: &PositionSide,
    size: u64,
    entry_price: u64,
    settlement_price: u64,
) -> i64 {
    calc_unrealized_pnl(side, size, entry_price, settlement_price)
}

/// Calculate trading fee
/// notional: notional value in USDC base units
/// fee_bps: fee in basis points
/// Returns: fee amount in USDC base units
pub fn calc_fee(notional: u64, fee_bps: u16) -> u64 {
    notional.saturating_mul(fee_bps as u64) / 10_000
}

/// Calculate maker rebate (negative fee)
/// notional: notional value in USDC base units
/// rebate_bps: rebate in basis points (stored as negative maker_fee)
/// Returns: rebate amount in USDC base units
pub fn calc_rebate(notional: u64, rebate_bps: u16) -> u64 {
    notional.saturating_mul(rebate_bps as u64) / 10_000
}

/// Calculate liquidation fee split between liquidator and insurance
/// remaining_collateral: collateral after covering losses
/// liquidation_fee_bps: liquidator's fee in bps
/// insurance_fee_bps: insurance fund's cut in bps
/// Returns: (liquidator_fee, insurance_fee)
pub fn calc_liquidation_fees(
    remaining_collateral: u64,
    liquidation_fee_bps: u16,
    insurance_fee_bps: u16,
) -> (u64, u64) {
    let liquidator_fee = remaining_collateral.saturating_mul(liquidation_fee_bps as u64) / 10_000;
    let insurance_fee = remaining_collateral.saturating_mul(insurance_fee_bps as u64) / 10_000;
    (liquidator_fee, insurance_fee)
}

/// Calculate new average entry price when adding to position
/// current_size: existing position size
/// current_entry: current average entry price
/// new_size: additional contracts being added
/// new_price: price of new contracts
/// Returns: new average entry price in cents
pub fn calc_new_entry_price(
    current_size: u64,
    current_entry: u64,
    new_size: u64,
    new_price: u64,
) -> u64 {
    if current_size == 0 {
        return new_price;
    }
    if new_size == 0 {
        return current_entry;
    }

    let total_size = current_size.saturating_add(new_size);
    if total_size == 0 {
        return 0;
    }

    // Weighted average
    let current_value = current_size.saturating_mul(current_entry);
    let new_value = new_size.saturating_mul(new_price);
    (current_value.saturating_add(new_value)) / total_size
}

/// Calculate remaining entry price after partial close
/// This uses FIFO (first-in-first-out) accounting
/// In practice, entry price stays the same when partially closing
pub fn calc_remaining_entry_price(
    _original_size: u64,
    original_entry: u64,
    _closed_size: u64,
    _close_price: u64,
) -> u64 {
    // Entry price doesn't change on partial close (standard practice)
    original_entry
}

/// Calculate profit/loss percentage
/// pnl: PnL in USDC base units
/// initial_margin: initial margin in USDC base units
/// Returns: percentage as basis points (negative if loss)
pub fn calc_pnl_percentage(pnl: i64, initial_margin: u64) -> i64 {
    if initial_margin == 0 {
        return 0;
    }
    (pnl * 10_000) / (initial_margin as i64)
}

/// Calculate ROE (Return on Equity)
/// pnl: PnL in USDC base units
/// equity: total equity in USDC base units
/// Returns: ROE as basis points
pub fn calc_roe(pnl: i64, equity: u64) -> i64 {
    if equity == 0 {
        return 0;
    }
    (pnl * 10_000) / (equity as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_long_profit() {
        // Long 100 contracts at 40c, price now 60c
        let pnl = calc_unrealized_pnl(&PositionSide::Long, 100, 40, 60);
        // Expected: (60-40) * 100 / 100 * 1_000_000 = 20_000_000 ($20)
        assert_eq!(pnl, 20_000_000);
    }

    #[test]
    fn test_long_loss() {
        // Long 100 contracts at 60c, price now 40c
        let pnl = calc_unrealized_pnl(&PositionSide::Long, 100, 60, 40);
        // Expected: -$20
        assert_eq!(pnl, -20_000_000);
    }

    #[test]
    fn test_short_profit() {
        // Short 100 contracts at 60c, price now 40c
        let pnl = calc_unrealized_pnl(&PositionSide::Short, 100, 60, 40);
        // Expected: $20 profit (short gains when price drops)
        assert_eq!(pnl, 20_000_000);
    }

    #[test]
    fn test_short_loss() {
        // Short 100 contracts at 40c, price now 60c
        let pnl = calc_unrealized_pnl(&PositionSide::Short, 100, 40, 60);
        // Expected: -$20 loss (short loses when price rises)
        assert_eq!(pnl, -20_000_000);
    }

    #[test]
    fn test_settlement_long_yes() {
        // Long at 50c, settles at 100c (YES)
        let pnl = calc_settlement_pnl(&PositionSide::Long, 100, 50, 100);
        // Expected: $50 profit
        assert_eq!(pnl, 50_000_000);
    }

    #[test]
    fn test_settlement_long_no() {
        // Long at 50c, settles at 0c (NO)
        let pnl = calc_settlement_pnl(&PositionSide::Long, 100, 50, 0);
        // Expected: -$50 loss
        assert_eq!(pnl, -50_000_000);
    }

    #[test]
    fn test_settlement_short_no() {
        // Short at 50c, settles at 0c (NO)
        let pnl = calc_settlement_pnl(&PositionSide::Short, 100, 50, 0);
        // Expected: $50 profit (short wins on NO)
        assert_eq!(pnl, 50_000_000);
    }

    #[test]
    fn test_calc_fee() {
        // $100 notional at 0.1% (10 bps)
        let fee = calc_fee(100_000_000, 10);
        assert_eq!(fee, 100_000); // $0.10
    }

    #[test]
    fn test_new_entry_price() {
        // 100 contracts at 50c, add 100 at 60c
        let new_entry = calc_new_entry_price(100, 50, 100, 60);
        assert_eq!(new_entry, 55); // Weighted average
    }

    #[test]
    fn test_pnl_percentage() {
        // $20 profit on $10 margin = 200% (20000 bps)
        let pct = calc_pnl_percentage(20_000_000, 10_000_000);
        assert_eq!(pct, 20_000);
    }
}
