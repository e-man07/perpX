"use client";

import { FC, useState, useMemo } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { Market } from "@/stores/marketStore";
import {
  MAX_LEVERAGE,
  MIN_LEVERAGE,
  DEFAULT_LEVERAGE,
  formatPrice,
  formatDollars,
  COLLATERAL_SYMBOL,
} from "@/lib/constants";

interface Props {
  market: Market;
  onSubmit?: (order: OrderParams) => Promise<void>;
}

export interface OrderParams {
  side: "long" | "short";
  size: number;
  leverage: number;
  collateral: number;
}

export const OrderForm: FC<Props> = ({ market, onSubmit }) => {
  const { connected } = useWallet();
  const [side, setSide] = useState<"long" | "short">("long");
  const [size, setSize] = useState<string>("100");
  const [leverage, setLeverage] = useState<number>(DEFAULT_LEVERAGE);
  const [loading, setLoading] = useState(false);

  const sizeNum = parseFloat(size) || 0;
  const currentPrice = side === "long" ? market.markPrice : 100 - market.markPrice;

  const notional = useMemo(() => {
    return (sizeNum * currentPrice) / 100;
  }, [sizeNum, currentPrice]);

  const requiredCollateral = useMemo(() => {
    return notional / leverage;
  }, [notional, leverage]);

  const liquidationPrice = useMemo(() => {
    if (sizeNum === 0) return 0;
    const maintenanceMargin = 0.0125;
    if (side === "long") {
      const liqPrice =
        currentPrice - (requiredCollateral * 100) / sizeNum * (1 - maintenanceMargin);
      return Math.max(0, liqPrice);
    } else {
      const liqPrice =
        currentPrice + (requiredCollateral * 100) / sizeNum * (1 - maintenanceMargin);
      return Math.min(100, liqPrice);
    }
  }, [side, currentPrice, sizeNum, requiredCollateral]);

  const maxProfit = useMemo(() => {
    if (side === "long") {
      return ((100 - currentPrice) * sizeNum) / 100;
    } else {
      return (currentPrice * sizeNum) / 100;
    }
  }, [side, currentPrice, sizeNum]);

  const maxLoss = useMemo(() => {
    return requiredCollateral;
  }, [requiredCollateral]);

  const handleSubmit = async () => {
    if (!connected || sizeNum === 0 || loading) return;

    setLoading(true);
    try {
      await onSubmit?.({
        side,
        size: sizeNum,
        leverage,
        collateral: requiredCollateral * 1_000_000,
      });
    } catch (error) {
      console.error("Order failed:", error);
    } finally {
      setLoading(false);
    }
  };

  const leverageColor = leverage <= 10 ? "text-kalshi" : leverage <= 25 ? "text-warning" : "text-loss";
  const isLong = side === "long";

  return (
    <div className="glass-card rounded-2xl p-4 sm:p-5">
      {/* Side Toggle */}
      <div className="flex rounded-xl bg-surface-100 p-1 mb-4 sm:mb-5">
        <button
          onClick={() => setSide("long")}
          className={`side-toggle side-toggle-long ${isLong ? "active" : ""}`}
        >
          <span className="flex items-center justify-center gap-2">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 10l7-7m0 0l7 7m-7-7v18" />
            </svg>
            Long
          </span>
        </button>
        <button
          onClick={() => setSide("short")}
          className={`side-toggle side-toggle-short ${!isLong ? "active" : ""}`}
        >
          <span className="flex items-center justify-center gap-2">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
            </svg>
            Short
          </span>
        </button>
      </div>

      {/* Size Input */}
      <div className="mb-5">
        <label className="block text-sm text-text-secondary mb-2 font-medium">
          Size
          <span className="text-text-muted ml-1">(contracts)</span>
        </label>
        <div className="relative">
          <input
            type="number"
            value={size}
            onChange={(e) => setSize(e.target.value)}
            className="input-dark pr-32 font-mono text-lg"
            placeholder="0"
            min="0"
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex gap-1.5">
            {[100, 500, 1000].map((preset) => (
              <button
                key={preset}
                onClick={() => setSize(preset.toString())}
                className="text-xs text-text-muted hover:text-white px-2 py-1 bg-surface-50
                         hover:bg-surface-100 rounded-md border border-border transition-all"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Leverage Slider */}
      <div className="mb-5">
        <div className="flex justify-between items-center mb-3">
          <label className="text-sm text-text-secondary font-medium">Leverage</label>
          <div className={`text-lg font-bold font-mono ${leverageColor}`}>
            {leverage}x
          </div>
        </div>
        <input
          type="range"
          min={MIN_LEVERAGE}
          max={MAX_LEVERAGE}
          value={leverage}
          onChange={(e) => setLeverage(parseInt(e.target.value))}
          className="leverage-slider"
        />
        <div className="flex justify-between text-xs text-text-muted mt-2">
          <span>{MIN_LEVERAGE}x</span>
          <span>10x</span>
          <span>25x</span>
          <span>{MAX_LEVERAGE}x</span>
        </div>
      </div>

      {/* Order Summary */}
      <div className="bg-surface-200 rounded-xl p-4 mb-5 space-y-3">
        <div className="flex justify-between items-center text-sm">
          <span className="text-text-muted">Entry Price</span>
          <span className="font-mono text-white">{formatPrice(currentPrice)}</span>
        </div>
        <div className="flex justify-between items-center text-sm">
          <span className="text-text-muted">Notional Value</span>
          <span className="font-mono text-white">{formatDollars(notional * 100)}</span>
        </div>
        <div className="flex justify-between items-center text-sm">
          <span className="text-text-muted">Required Collateral</span>
          <span className="font-mono text-white">
            {formatDollars(requiredCollateral * 100)}
            <span className="text-text-muted ml-1">{COLLATERAL_SYMBOL}</span>
          </span>
        </div>
        <div className="flex justify-between items-center text-sm">
          <span className="text-text-muted">Liquidation Price</span>
          <span className={`font-mono ${isLong ? "text-loss" : "text-profit"}`}>
            {formatPrice(liquidationPrice)}
          </span>
        </div>

        <div className="border-t border-border pt-3 mt-3 space-y-2">
          <div className="flex justify-between items-center text-sm">
            <span className="text-text-muted">Max Profit</span>
            <span className="font-mono text-profit font-medium">
              +{formatDollars(maxProfit * 100)}
            </span>
          </div>
          <div className="flex justify-between items-center text-sm">
            <span className="text-text-muted">Max Loss</span>
            <span className="font-mono text-loss font-medium">
              -{formatDollars(maxLoss * 100)}
            </span>
          </div>
        </div>
      </div>

      {/* Submit Button */}
      {connected ? (
        <button
          onClick={handleSubmit}
          disabled={sizeNum === 0 || loading}
          className={`w-full py-4 rounded-xl font-semibold text-lg transition-all duration-200
                     disabled:opacity-50 disabled:cursor-not-allowed ${
                       isLong
                         ? "bg-profit text-black hover:shadow-glow-sm"
                         : "bg-loss text-white hover:shadow-[0_0_20px_rgba(255,59,59,0.4)]"
                     }`}
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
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
              Processing...
            </span>
          ) : (
            <span className="flex items-center justify-center gap-2">
              {isLong ? (
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 10l7-7m0 0l7 7m-7-7v18" />
                </svg>
              ) : (
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                </svg>
              )}
              {isLong ? "Long" : "Short"} {sizeNum.toLocaleString()} Contracts
            </span>
          )}
        </button>
      ) : (
        <WalletMultiButton className="!w-full !justify-center" />
      )}

      {/* Risk Warning */}
      <p className="text-[11px] text-text-muted text-center mt-4 leading-relaxed">
        Trading with leverage involves significant risk. You may lose more than your initial deposit.
      </p>
    </div>
  );
};

export default OrderForm;
