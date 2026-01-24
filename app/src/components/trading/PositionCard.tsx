"use client";

import { FC, useState } from "react";
import { Position } from "@/stores/marketStore";
import { formatPrice, formatDollars, formatPercent } from "@/lib/constants";

interface Props {
  position: Position;
  currentPrice: number;
  onClose?: (position: Position) => Promise<void>;
  onAddMargin?: (position: Position, amount: number) => Promise<void>;
  onRemoveMargin?: (position: Position, amount: number) => Promise<void>;
}

export const PositionCard: FC<Props> = ({
  position,
  currentPrice,
  onClose,
  onAddMargin,
  onRemoveMargin,
}) => {
  const [loading, setLoading] = useState(false);
  const [showAddMargin, setShowAddMargin] = useState(false);
  const [showRemoveMargin, setShowRemoveMargin] = useState(false);
  const [marginAmount, setMarginAmount] = useState("");

  const isLong = position.side === "long";
  const priceDiff = currentPrice - position.entryPrice;
  const pnl = isLong
    ? (priceDiff * position.size) / 100
    : (-priceDiff * position.size) / 100;
  const pnlPercent = (pnl / (position.collateral / 1_000_000)) * 100;
  const isProfitable = pnl >= 0;

  const distanceToLiq = isLong
    ? currentPrice - position.liquidationPrice
    : position.liquidationPrice - currentPrice;
  const liqRisk =
    distanceToLiq < 10 ? "high" : distanceToLiq < 20 ? "medium" : "low";

  const handleClose = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await onClose?.(position);
    } catch (error) {
      console.error("Failed to close position:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleAddMargin = async () => {
    if (loading || !marginAmount) return;
    setLoading(true);
    try {
      // Pass raw USDC amount - conversion to base units happens in useTrading
      await onAddMargin?.(position, parseFloat(marginAmount));
      setShowAddMargin(false);
      setMarginAmount("");
    } catch (error) {
      console.error("Failed to add margin:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveMargin = async () => {
    if (loading || !marginAmount) return;
    setLoading(true);
    try {
      // Pass raw USDC amount - conversion to base units happens in useTrading
      await onRemoveMargin?.(position, parseFloat(marginAmount));
      setShowRemoveMargin(false);
      setMarginAmount("");
    } catch (error) {
      console.error("Failed to remove margin:", error);
    } finally {
      setLoading(false);
    }
  };

  // Calculate margin health for warnings
  const marginHealthPercent = position.marginRatio / 100; // Convert bps to percent
  const isLiquidationDanger = liqRisk === "high" || marginHealthPercent < 3;
  const isLiquidationWarning = liqRisk === "medium" || marginHealthPercent < 5;

  return (
    <div className={`glass-card rounded-2xl p-4 sm:p-5 ${isLiquidationDanger ? "ring-2 ring-loss" : ""}`}>
      {/* Liquidation Warning Banner */}
      {isLiquidationDanger && (
        <div className="mb-4 p-3 bg-loss/20 border border-loss/50 rounded-xl flex items-center gap-3">
          <div className="w-10 h-10 bg-loss/30 rounded-full flex items-center justify-center flex-shrink-0">
            <svg className="w-6 h-6 text-loss" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <div className="flex-1">
            <div className="text-loss font-bold text-sm">Liquidation Risk!</div>
            <div className="text-loss/80 text-xs">
              Add margin immediately or close position. Current price is {distanceToLiq.toFixed(1)}¢ from liquidation.
            </div>
          </div>
        </div>
      )}

      {/* Lower Priority Warning */}
      {!isLiquidationDanger && isLiquidationWarning && (
        <div className="mb-4 p-3 bg-warning/10 border border-warning/30 rounded-xl flex items-center gap-3">
          <svg className="w-5 h-5 text-warning flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <div className="text-warning/90 text-xs">
            Position approaching liquidation zone. Consider adding margin.
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
              isLong ? "bg-profit/10" : "bg-loss/10"
            }`}
          >
            {isLong ? (
              <svg
                className="w-5 h-5 text-profit"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 10l7-7m0 0l7 7m-7-7v18"
                />
              </svg>
            ) : (
              <svg
                className="w-5 h-5 text-loss"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 14l-7 7m0 0l-7-7m7 7V3"
                />
              </svg>
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`text-xs font-semibold uppercase tracking-wider ${
                  isLong ? "text-profit" : "text-loss"
                }`}
              >
                {isLong ? "Long" : "Short"}
              </span>
              <span className="text-xs text-text-muted">
                {position.leverage}x
              </span>
            </div>
            <span className="text-sm text-white font-medium">
              {position.marketId}
            </span>
          </div>
        </div>

        {/* PnL Badge */}
        <div
          className={`px-3 py-2 rounded-xl ${
            isProfitable ? "bg-profit/10" : "bg-loss/10"
          }`}
        >
          <div
            className={`text-lg font-bold font-mono ${
              isProfitable ? "text-profit" : "text-loss"
            }`}
          >
            {isProfitable ? "+" : ""}
            {formatDollars(pnl * 100)}
          </div>
          <div
            className={`text-xs font-medium ${
              isProfitable ? "text-profit" : "text-loss"
            }`}
          >
            {isProfitable ? "+" : ""}
            {pnlPercent.toFixed(2)}%
          </div>
        </div>
      </div>

      {/* Position Details Grid */}
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div className="bg-surface-200 rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider text-text-muted mb-1">
            Size
          </div>
          <div className="text-white font-mono font-medium">
            {position.size.toLocaleString()}
          </div>
        </div>
        <div className="bg-surface-200 rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider text-text-muted mb-1">
            Entry Price
          </div>
          <div className="text-white font-mono font-medium">
            {formatPrice(position.entryPrice)}
          </div>
        </div>
        <div className="bg-surface-200 rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider text-text-muted mb-1">
            Mark Price
          </div>
          <div className="text-white font-mono font-medium">
            {formatPrice(currentPrice)}
          </div>
        </div>
        <div className="bg-surface-200 rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider text-text-muted mb-1">
            Liq. Price
          </div>
          <div
            className={`font-mono font-medium ${
              liqRisk === "high"
                ? "text-loss"
                : liqRisk === "medium"
                ? "text-warning"
                : "text-text-secondary"
            }`}
          >
            {formatPrice(position.liquidationPrice)}
          </div>
        </div>
      </div>

      {/* Margin Info */}
      <div className="flex justify-between items-center py-3 border-t border-b border-border mb-4">
        <div>
          <div className="text-xs text-text-muted">Collateral</div>
          <div className="text-white font-mono">
            {formatDollars((position.collateral / 1_000_000) * 100)}
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-text-muted">Margin Ratio</div>
          <div
            className={`font-mono ${
              position.marginRatio < 200
                ? "text-loss"
                : position.marginRatio < 500
                ? "text-warning"
                : "text-profit"
            }`}
          >
            {formatPercent(position.marginRatio)}
          </div>
        </div>
      </div>

      {/* Add Margin Form */}
      {showAddMargin && (
        <div className="mb-4 p-4 bg-surface-200 rounded-xl animate-slide-up">
          <label className="block text-xs text-text-muted mb-2">
            Add Margin (USDC)
          </label>
          <input
            type="number"
            value={marginAmount}
            onChange={(e) => setMarginAmount(e.target.value)}
            placeholder="0.00"
            className="input-dark mb-3 font-mono"
          />
          <div className="flex gap-2">
            <button
              onClick={handleAddMargin}
              disabled={loading || !marginAmount}
              className="flex-1 py-2.5 bg-kalshi hover:bg-kalshi-400 disabled:bg-kalshi/50
                       rounded-lg text-black text-sm font-semibold transition-all"
            >
              Confirm
            </button>
            <button
              onClick={() => { setShowAddMargin(false); setMarginAmount(""); }}
              className="flex-1 py-2.5 bg-surface-50 hover:bg-surface-100 border border-border
                       rounded-lg text-white text-sm font-semibold transition-all"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Remove Margin Form */}
      {showRemoveMargin && (
        <div className="mb-4 p-4 bg-surface-200 rounded-xl animate-slide-up">
          <label className="block text-xs text-text-muted mb-2">
            Remove Margin (USDC)
          </label>
          <div className="text-xs text-text-muted mb-2">
            Available: {formatDollars((position.collateral / 1_000_000) * 100)} (max withdrawable depends on margin requirements)
          </div>
          <input
            type="number"
            value={marginAmount}
            onChange={(e) => setMarginAmount(e.target.value)}
            placeholder="0.00"
            className="input-dark mb-3 font-mono"
          />
          <div className="flex gap-2">
            <button
              onClick={handleRemoveMargin}
              disabled={loading || !marginAmount}
              className="flex-1 py-2.5 bg-warning hover:bg-warning/80 disabled:bg-warning/50
                       rounded-lg text-black text-sm font-semibold transition-all"
            >
              Withdraw
            </button>
            <button
              onClick={() => { setShowRemoveMargin(false); setMarginAmount(""); }}
              className="flex-1 py-2.5 bg-surface-50 hover:bg-surface-100 border border-border
                       rounded-lg text-white text-sm font-semibold transition-all"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2">
        <button
          onClick={() => {
            setShowAddMargin(!showAddMargin);
            setShowRemoveMargin(false);
          }}
          className={`flex-1 py-3 border rounded-xl text-sm font-semibold transition-all
                   flex items-center justify-center gap-2
                   ${showAddMargin
                     ? "bg-kalshi/10 border-kalshi text-kalshi"
                     : "bg-surface-50 hover:bg-surface-100 border-border text-white"}`}
        >
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 6v6m0 0v6m0-6h6m-6 0H6"
            />
          </svg>
          Add
        </button>
        <button
          onClick={() => {
            setShowRemoveMargin(!showRemoveMargin);
            setShowAddMargin(false);
          }}
          className={`flex-1 py-3 border rounded-xl text-sm font-semibold transition-all
                   flex items-center justify-center gap-2
                   ${showRemoveMargin
                     ? "bg-warning/10 border-warning text-warning"
                     : "bg-surface-50 hover:bg-surface-100 border-border text-white"}`}
        >
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M20 12H4"
            />
          </svg>
          Remove
        </button>
        <button
          onClick={handleClose}
          disabled={loading}
          className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all
                   flex items-center justify-center gap-2 disabled:opacity-50
                   ${
                     isProfitable
                       ? "bg-profit/10 text-profit hover:bg-profit/20 border border-profit/30"
                       : "bg-loss/10 text-loss hover:bg-loss/20 border border-loss/30"
                   }`}
        >
          {loading ? (
            <>
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                  fill="none"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
              Closing...
            </>
          ) : (
            <>
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
              Close Position
            </>
          )}
        </button>
      </div>
    </div>
  );
};

export default PositionCard;
