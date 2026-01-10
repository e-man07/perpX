"use client";

import { FC, useState } from "react";
import { Position } from "@/stores/marketStore";
import { formatPrice, formatDollars, formatPercent } from "@/lib/constants";

interface Props {
  position: Position;
  currentPrice: number;
  onClose?: (position: Position) => Promise<void>;
  onAddMargin?: (position: Position, amount: number) => Promise<void>;
}

export const PositionCard: FC<Props> = ({
  position,
  currentPrice,
  onClose,
  onAddMargin,
}) => {
  const [loading, setLoading] = useState(false);
  const [showAddMargin, setShowAddMargin] = useState(false);
  const [marginAmount, setMarginAmount] = useState("");

  const isLong = position.side === "long";
  const priceDiff = currentPrice - position.entryPrice;
  const pnl = isLong ? priceDiff * position.size / 100 : -priceDiff * position.size / 100;
  const pnlPercent = (pnl / (position.collateral / 1_000_000)) * 100;
  const isProfitable = pnl >= 0;

  // Calculate distance to liquidation
  const distanceToLiq = isLong
    ? currentPrice - position.liquidationPrice
    : position.liquidationPrice - currentPrice;
  const liqRisk = distanceToLiq < 10 ? "high" : distanceToLiq < 20 ? "medium" : "low";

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
      await onAddMargin?.(position, parseFloat(marginAmount) * 1_000_000);
      setShowAddMargin(false);
      setMarginAmount("");
    } catch (error) {
      console.error("Failed to add margin:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span
            className={`text-xs font-medium px-2 py-1 rounded ${
              isLong ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"
            }`}
          >
            {isLong ? "LONG" : "SHORT"}
          </span>
          <span className="text-white font-medium">{position.marketId}</span>
        </div>
        <span className="text-xs text-gray-400">{position.leverage}x</span>
      </div>

      {/* Position Details */}
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <div className="text-xs text-gray-500">Size</div>
          <div className="text-white">{position.size.toLocaleString()}</div>
        </div>
        <div>
          <div className="text-xs text-gray-500">Entry Price</div>
          <div className="text-white">{formatPrice(position.entryPrice)}</div>
        </div>
        <div>
          <div className="text-xs text-gray-500">Mark Price</div>
          <div className="text-white">{formatPrice(currentPrice)}</div>
        </div>
        <div>
          <div className="text-xs text-gray-500">Liq. Price</div>
          <div
            className={
              liqRisk === "high"
                ? "text-red-400"
                : liqRisk === "medium"
                ? "text-yellow-400"
                : "text-gray-400"
            }
          >
            {formatPrice(position.liquidationPrice)}
          </div>
        </div>
      </div>

      {/* PnL */}
      <div className="bg-gray-700/30 rounded-lg p-3 mb-3">
        <div className="flex justify-between items-center">
          <span className="text-sm text-gray-400">Unrealized PnL</span>
          <div className="text-right">
            <div
              className={`text-lg font-bold ${
                isProfitable ? "text-green-400" : "text-red-400"
              }`}
            >
              {isProfitable ? "+" : ""}
              {formatDollars(pnl * 100)}
            </div>
            <div
              className={`text-xs ${
                isProfitable ? "text-green-400" : "text-red-400"
              }`}
            >
              ({isProfitable ? "+" : ""}
              {pnlPercent.toFixed(2)}%)
            </div>
          </div>
        </div>
      </div>

      {/* Margin Info */}
      <div className="flex justify-between text-sm mb-3">
        <span className="text-gray-400">Collateral</span>
        <span className="text-white">
          {formatDollars((position.collateral / 1_000_000) * 100)}
        </span>
      </div>
      <div className="flex justify-between text-sm mb-4">
        <span className="text-gray-400">Margin Ratio</span>
        <span
          className={
            position.marginRatio < 200
              ? "text-red-400"
              : position.marginRatio < 500
              ? "text-yellow-400"
              : "text-green-400"
          }
        >
          {formatPercent(position.marginRatio)}
        </span>
      </div>

      {/* Add Margin Form */}
      {showAddMargin && (
        <div className="mb-3 p-3 bg-gray-700/30 rounded-lg">
          <input
            type="number"
            value={marginAmount}
            onChange={(e) => setMarginAmount(e.target.value)}
            placeholder="Amount in USDC"
            className="w-full bg-gray-700/50 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm mb-2"
          />
          <div className="flex gap-2">
            <button
              onClick={handleAddMargin}
              disabled={loading || !marginAmount}
              className="flex-1 py-2 bg-purple-500 hover:bg-purple-600 disabled:bg-purple-500/50 rounded-lg text-white text-sm font-medium"
            >
              Confirm
            </button>
            <button
              onClick={() => setShowAddMargin(false)}
              className="flex-1 py-2 bg-gray-600 hover:bg-gray-500 rounded-lg text-white text-sm font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2">
        <button
          onClick={() => setShowAddMargin(!showAddMargin)}
          className="flex-1 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg text-white text-sm font-medium transition-colors"
        >
          Add Margin
        </button>
        <button
          onClick={handleClose}
          disabled={loading}
          className={`flex-1 py-2 rounded-lg text-white text-sm font-medium transition-colors ${
            isProfitable
              ? "bg-green-500 hover:bg-green-600"
              : "bg-red-500 hover:bg-red-600"
          } disabled:opacity-50`}
        >
          {loading ? "Closing..." : "Close Position"}
        </button>
      </div>
    </div>
  );
};

export default PositionCard;
