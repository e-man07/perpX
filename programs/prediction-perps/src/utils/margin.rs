use crate::state::PositionSide;

/// Basis points constant (100% = 10000 bps)
pub const BPS_DENOMINATOR: u64 = 10_000;

/// Price is in cents (0-100 for prediction markets)
pub const PRICE_DECIMALS: u64 = 100;

/// Collateral decimals (USDC = 6 decimals)
pub const COLLATERAL_DECIMALS: u64 = 1_000_000;

/// Calculate notional value of a position
/// size: number of contracts
/// price: price in cents (0-100)
/// Returns: notional value in collateral base units
pub fn calc_notional(size: u64, price: u64) -> u64 {
    // 1 contract = $1 at settlement
    // Notional = size * price / 100 (convert cents to dollars)
    // Result is in dollars (not in USDC decimals yet)
    size.saturating_mul(price) / PRICE_DECIMALS
}

/// Calculate notional with USDC decimals
/// Returns: notional value in USDC base units (6 decimals)
pub fn calc_notional_usdc(size: u64, price: u64) -> u64 {
    calc_notional(size, price).saturating_mul(COLLATERAL_DECIMALS)
}

/// Calculate required initial margin for a position
/// size: number of contracts
/// price: current price in cents
/// leverage: leverage multiplier (1-40)
/// Returns: required margin in dollars
pub fn calc_initial_margin(size: u64, price: u64, leverage: u8) -> u64 {
    if leverage == 0 {
        return u64::MAX; // Prevent division by zero
    }
    let notional = calc_notional(size, price);
    notional / (leverage as u64)
}

/// Calculate required initial margin in USDC
pub fn calc_initial_margin_usdc(size: u64, price: u64, leverage: u8) -> u64 {
    calc_initial_margin(size, price, leverage).saturating_mul(COLLATERAL_DECIMALS)
}

/// Calculate maintenance margin requirement
/// size: number of contracts
/// price: current price in cents
/// maintenance_margin_bps: maintenance margin in basis points
/// Returns: maintenance margin in dollars
pub fn calc_maintenance_margin(size: u64, price: u64, maintenance_margin_bps: u16) -> u64 {
    let notional = calc_notional(size, price);
    notional.saturating_mul(maintenance_margin_bps as u64) / BPS_DENOMINATOR
}

/// Calculate maintenance margin in USDC
pub fn calc_maintenance_margin_usdc(size: u64, price: u64, maintenance_margin_bps: u16) -> u64 {
    calc_maintenance_margin(size, price, maintenance_margin_bps).saturating_mul(COLLATERAL_DECIMALS)
}

/// Calculate position equity (collateral + unrealized PnL)
/// collateral: deposited collateral in USDC base units
/// unrealized_pnl: current PnL in USDC base units (can be negative)
/// Returns: equity in USDC base units
pub fn calc_equity(collateral: u64, unrealized_pnl: i64) -> i64 {
    collateral as i64 + unrealized_pnl
}

/// Calculate margin ratio in basis points
/// collateral: deposited collateral
/// unrealized_pnl: current unrealized PnL (signed)
/// notional: position notional value
/// Returns: margin ratio in bps (10000 = 100%)
pub fn calc_margin_ratio_bps(collateral: u64, unrealized_pnl: i64, notional: u64) -> u64 {
    if notional == 0 {
        return BPS_DENOMINATOR; // 100% if no position
    }

    let equity = calc_equity(collateral, unrealized_pnl);
    if equity <= 0 {
        return 0;
    }

    ((equity as u64) * BPS_DENOMINATOR) / notional
}

/// Calculate liquidation price for a position
/// side: Long or Short
/// entry_price: average entry price in cents
/// collateral: deposited collateral in USDC base units
/// size: number of contracts
/// maintenance_margin_bps: maintenance margin requirement in bps
/// Returns: liquidation price in cents
pub fn calc_liquidation_price(
    side: &PositionSide,
    entry_price: u64,
    collateral: u64,
    size: u64,
    maintenance_margin_bps: u16,
) -> u64 {
    if size == 0 {
        return 0;
    }

    // Use scaled math to avoid precision loss
    // collateral is in USDC base units (6 decimals)
    // We need: collateral_cents_per_contract = (collateral / 10^6) * 100 / size
    // Reorder to avoid precision loss: (collateral * 100) / (10^6 * size)
    // Simplify: (collateral * 100) / (size * 10^6)

    let maint_factor = maintenance_margin_bps as u64;

    // Calculate how much the price can move before liquidation
    // collateral_per_contract in cents = collateral * 100 / (size * COLLATERAL_DECIMALS)
    // But we need to scale up first to avoid integer division truncation

    // Effective buffer = collateral * 100 / (size * 10^6)
    // Using u128 to avoid overflow
    let collateral_scaled = (collateral as u128) * (PRICE_DECIMALS as u128);
    let size_scaled = (size as u128) * (COLLATERAL_DECIMALS as u128);

    // Price buffer per contract (how many cents per contract the collateral covers)
    let price_buffer = if size_scaled > 0 {
        (collateral_scaled / size_scaled) as u64
    } else {
        0
    };

    // Adjust for maintenance margin (we get liquidated before losing all collateral)
    // effective_buffer = price_buffer * (10000 - maint_factor) / 10000
    let effective_buffer = price_buffer
        .saturating_mul(BPS_DENOMINATOR.saturating_sub(maint_factor))
        / BPS_DENOMINATOR;

    match side {
        PositionSide::Long => {
            // Long gets liquidated when price drops
            // liq_price = entry_price - effective_buffer
            entry_price.saturating_sub(effective_buffer).max(0)
        }
        PositionSide::Short => {
            // Short gets liquidated when price rises
            // liq_price = entry_price + effective_buffer
            entry_price.saturating_add(effective_buffer).min(100)
        }
    }
}

/// Check if a position should be liquidated
/// Returns true if margin ratio is below maintenance requirement
pub fn is_liquidatable(
    collateral: u64,
    unrealized_pnl: i64,
    notional: u64,
    maintenance_margin_bps: u16,
) -> bool {
    let margin_ratio = calc_margin_ratio_bps(collateral, unrealized_pnl, notional);
    margin_ratio < maintenance_margin_bps as u64
}

/// Calculate maximum position size for given collateral and leverage
/// collateral: available collateral in USDC base units
/// leverage: leverage multiplier
/// price: current price in cents
/// Returns: max position size in contracts
pub fn calc_max_position_size(collateral: u64, leverage: u8, price: u64) -> u64 {
    if price == 0 || leverage == 0 {
        return 0;
    }

    // collateral (USDC units) / 10^6 = dollars
    // max_notional = dollars * leverage
    // max_size = max_notional * 100 / price

    let collateral_dollars = collateral / COLLATERAL_DECIMALS;
    let max_notional = collateral_dollars.saturating_mul(leverage as u64);
    max_notional.saturating_mul(PRICE_DECIMALS) / price
}

/// Calculate effective leverage based on position and collateral
pub fn calc_effective_leverage(notional: u64, collateral: u64) -> u64 {
    if collateral == 0 {
        return 0;
    }
    let collateral_dollars = collateral / COLLATERAL_DECIMALS;
    if collateral_dollars == 0 {
        return 0;
    }
    notional / collateral_dollars
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_calc_notional() {
        // 100 contracts at 50 cents = $50 notional
        assert_eq!(calc_notional(100, 50), 50);

        // 1000 contracts at 25 cents = $250 notional
        assert_eq!(calc_notional(1000, 25), 250);
    }

    #[test]
    fn test_calc_initial_margin() {
        // $100 notional at 10x leverage = $10 margin
        // 200 contracts at 50 cents = $100 notional
        assert_eq!(calc_initial_margin(200, 50, 10), 10);

        // At 20x leverage = $5 margin
        assert_eq!(calc_initial_margin(200, 50, 20), 5);
    }

    #[test]
    fn test_calc_maintenance_margin() {
        // $100 notional at 5% (500 bps) = $5 maintenance
        assert_eq!(calc_maintenance_margin(200, 50, 500), 5);
    }

    #[test]
    fn test_calc_margin_ratio() {
        // $10 collateral, $0 pnl, $100 notional = 10% (1000 bps)
        assert_eq!(calc_margin_ratio_bps(10_000_000, 0, 100_000_000), 1000);
    }

    #[test]
    fn test_liquidation_price_long() {
        // Long 100 contracts at 50 cents, $10 collateral, 1.25% maintenance
        // $10 / 100 contracts = $0.10 per contract = 10 cents buffer
        // With 1.25% maint, effective buffer ≈ 9.875 cents
        // Liq price ≈ 50 - 9.875 ≈ 40
        let liq = calc_liquidation_price(
            &PositionSide::Long,
            50,
            10_000_000, // $10 in USDC units
            100,
            125, // 1.25% maintenance
        );
        assert!(liq >= 40 && liq <= 42, "Liquidation price: {}", liq);
    }

    #[test]
    fn test_liquidation_price_short() {
        // Short 100 contracts at 50 cents, $10 collateral, 1.25% maintenance
        // Liq price ≈ 50 + 9.875 ≈ 60
        let liq = calc_liquidation_price(
            &PositionSide::Short,
            50,
            10_000_000, // $10 in USDC units
            100,
            125, // 1.25% maintenance
        );
        assert!(liq >= 58 && liq <= 60, "Liquidation price: {}", liq);
    }

    #[test]
    fn test_liquidation_price_small_collateral() {
        // Long 5 contracts at 35 cents, $0.35 collateral, 1.25% maintenance
        // $0.35 / 5 contracts = $0.07 per contract = 7 cents buffer
        // With 1.25% maint, effective buffer ≈ 6.9 cents
        // Liq price ≈ 35 - 6.9 ≈ 28
        let liq = calc_liquidation_price(
            &PositionSide::Long,
            35,
            350_000, // $0.35 in USDC units
            5,
            125, // 1.25% maintenance
        );
        assert!(liq >= 27 && liq <= 29, "Liquidation price: {}", liq);
    }

    #[test]
    fn test_max_position_size() {
        // $10 collateral at 10x leverage at 50 cents = 200 contracts max
        let max_size = calc_max_position_size(10_000_000, 10, 50);
        assert_eq!(max_size, 200);
    }
}
