"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { OrderForm } from "@/components/trading/OrderForm";
import { PositionCard } from "@/components/trading/PositionCard";
import dynamic from "next/dynamic";
import { useTrading } from "@/hooks/useTrading";
import { usePositions, OnChainPosition } from "@/hooks/usePositions";

// Dynamic import for TradingView chart (client-side only)
const MarketChart = dynamic(
  () => import("@/components/trading/MarketChart").then((mod) => mod.MarketChart),
  {
    ssr: false,
    loading: () => (
      <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4 h-[380px] flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-500"></div>
      </div>
    ),
  }
);
import { Market, Position, useMarketStore } from "@/stores/marketStore";
import { formatPrice, formatDollars, MARKET_CATEGORIES } from "@/lib/constants";
import { fetchKalshiMarket, mapKalshiMarket } from "@/lib/kalshi";

function TradePageContent() {
  const params = useParams();
  const marketId = params.marketId as string;

  // Trading hooks for on-chain operations
  const { openPosition, closePosition, loading: tradingLoading, error: tradingError, connected } = useTrading();
  const { positions, fetchPositions } = usePositions();

  const [market, setMarket] = useState<Market | null>(null);
  const [loading, setLoading] = useState(true);
  const [txStatus, setTxStatus] = useState<{ type: "success" | "error" | null; message: string }>({ type: null, message: "" });

  // Find user's position for this market (by market index - demo uses index 0)
  const marketIndex = market?.marketIndex || 0;
  const userPosition = positions.find((p) => p.marketIndex === marketIndex);

  useEffect(() => {
    const loadMarket = async () => {
      setLoading(true);
      try {
        const kalshiMarket = await fetchKalshiMarket(marketId);
        const mappedMarket = mapKalshiMarket(kalshiMarket);
        setMarket(mappedMarket);
      } catch (error) {
        console.error("Failed to fetch market:", error);
        setMarket(null);
      } finally {
        setLoading(false);
      }
    };

    loadMarket();

    // Refresh every 10 seconds
    const interval = setInterval(loadMarket, 10000);
    return () => clearInterval(interval);
  }, [marketId]);

  // Clear tx status after 5 seconds
  useEffect(() => {
    if (txStatus.type) {
      const timer = setTimeout(() => setTxStatus({ type: null, message: "" }), 5000);
      return () => clearTimeout(timer);
    }
  }, [txStatus]);

  const handleOpenPosition = useCallback(async (orderParams: any) => {
    if (!market) return;

    try {
      setTxStatus({ type: null, message: "" });

      // Use wide slippage tolerance since demo on-chain market has fixed price
      // On-chain mark_price is 50 (from initialization), so we use 0-100 range
      const tx = await openPosition({
        marketIndex,
        side: orderParams.side,
        size: orderParams.size,
        leverage: orderParams.leverage,
        collateral: orderParams.collateral / 1_000_000, // Convert back from base units
        maxPrice: orderParams.side === "long" ? 100 : undefined, // Allow any price up to 100
        minPrice: orderParams.side === "short" ? 0 : undefined,  // Allow any price down to 0
      });

      setTxStatus({
        type: "success",
        message: `Position opened! TX: ${tx.slice(0, 8)}...${tx.slice(-8)}`
      });

      // Refresh positions
      await fetchPositions();
    } catch (error: any) {
      console.error("Failed to open position:", error);
      setTxStatus({
        type: "error",
        message: error.message || "Failed to open position"
      });
    }
  }, [market, marketIndex, openPosition, fetchPositions]);

  const handleClosePosition = useCallback(async (position: Position | OnChainPosition) => {
    try {
      setTxStatus({ type: null, message: "" });

      const tx = await closePosition({
        marketIndex,
        size: 0, // Close all
      });

      setTxStatus({
        type: "success",
        message: `Position closed! TX: ${tx.slice(0, 8)}...${tx.slice(-8)}`
      });

      // Refresh positions
      await fetchPositions();
    } catch (error: any) {
      console.error("Failed to close position:", error);
      setTxStatus({
        type: "error",
        message: error.message || "Failed to close position"
      });
    }
  }, [marketIndex, closePosition, fetchPositions]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-500"></div>
      </div>
    );
  }

  if (!market) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="text-center py-12">
          <h2 className="text-2xl font-bold text-white mb-4">Market Not Found</h2>
          <p className="text-gray-400 mb-6">
            The market &quot;{marketId}&quot; could not be found.
          </p>
          <Link
            href="/"
            className="text-purple-400 hover:text-purple-300"
          >
            ← Back to Markets
          </Link>
        </div>
      </div>
    );
  }

  const category = MARKET_CATEGORIES[market.category as keyof typeof MARKET_CATEGORIES] ||
    MARKET_CATEGORIES.Custom;

  const timeRemaining = getTimeRemaining(market.expiryTimestamp);

  // Convert OnChainPosition to Position format for PositionCard
  const positionForCard: Position | null = userPosition
    ? {
        publicKey: userPosition.publicKey,
        marketId: market?.marketId || "",
        side: userPosition.side,
        size: userPosition.size,
        entryPrice: userPosition.entryPrice,
        leverage: userPosition.leverage,
        collateral: userPosition.collateral * 1_000_000, // Convert to base units for display
        liquidationPrice: userPosition.liquidationPrice,
        unrealizedPnl: userPosition.unrealizedPnl * 1_000_000,
        marginRatio: userPosition.marginRatio,
      }
    : null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Transaction Status Toast */}
      {txStatus.type && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-lg shadow-lg transition-all ${
            txStatus.type === "success"
              ? "bg-green-500/90 text-white"
              : "bg-red-500/90 text-white"
          }`}
        >
          <div className="flex items-center gap-2">
            {txStatus.type === "success" ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            )}
            <span className="text-sm">{txStatus.message}</span>
          </div>
        </div>
      )}

      {/* Breadcrumb */}
      <div className="mb-6">
        <Link href="/" className="text-gray-400 hover:text-white text-sm">
          ← Back to Markets
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Market Header */}
          <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <span
                  className={`text-xs font-medium px-2 py-1 rounded-full ${category.color} text-white inline-block mb-2`}
                >
                  {category.label}
                </span>
                <h1 className="text-2xl font-bold text-white mb-2">
                  {market.title}
                </h1>
                <p className="text-gray-400 text-sm">{market.marketId}</p>
              </div>
              <div className="text-right">
                <div className="text-3xl font-bold text-white">
                  {formatPrice(market.markPrice)}
                </div>
                <div className="text-sm text-gray-400">YES Price</div>
              </div>
            </div>

            {/* Market Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t border-gray-700">
              <div>
                <div className="text-sm text-gray-400">Time Remaining</div>
                <div className="text-lg font-medium text-white">{timeRemaining}</div>
              </div>
              <div>
                <div className="text-sm text-gray-400">24h Volume</div>
                <div className="text-lg font-medium text-white">
                  {formatDollars(market.volume24h)}
                </div>
              </div>
              <div>
                <div className="text-sm text-gray-400">Open Interest</div>
                <div className="text-lg font-medium text-white">
                  {formatDollars(market.openInterest)}
                </div>
              </div>
              <div>
                <div className="text-sm text-gray-400">Status</div>
                <div className="text-lg font-medium text-green-400 capitalize">
                  {market.status}
                </div>
              </div>
            </div>
          </div>

          {/* Price Chart */}
          <MarketChart currentPrice={market.markPrice} marketId={market.marketId} />

          {/* User Position */}
          {positionForCard && (
            <div>
              <h3 className="text-lg font-medium text-white mb-4">Your Position</h3>
              <PositionCard
                position={positionForCard}
                currentPrice={market.markPrice}
                onClose={() => handleClosePosition(positionForCard)}
              />
            </div>
          )}

          {/* Market Info */}
          <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-6">
            <h3 className="text-lg font-medium text-white mb-4">About This Market</h3>
            <div className="space-y-4 text-gray-300">
              <p>
                This is a binary prediction market where you can go long (betting YES)
                or short (betting NO) on the outcome with leverage up to 40x.
              </p>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-gray-500">Settlement:</span>{" "}
                  <span className="text-white">
                    {new Date(market.expiryTimestamp * 1000).toLocaleDateString()}
                  </span>
                </div>
                <div>
                  <span className="text-gray-500">Max Leverage:</span>{" "}
                  <span className="text-white">40x</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Order Form Sidebar */}
        <div className="lg:col-span-1">
          <div className="sticky top-20">
            <h3 className="text-lg font-medium text-white mb-4">Place Order</h3>
            <OrderForm market={market} onSubmit={handleOpenPosition} />
          </div>
        </div>
      </div>
    </div>
  );
}

function getTimeRemaining(timestamp: number): string {
  const now = Date.now() / 1000;
  const diff = timestamp - now;

  if (diff <= 0) return "Expired";

  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const minutes = Math.floor((diff % 3600) / 60);

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

// Export dynamic wrapper to avoid SSR issues with wallet hooks
export default dynamic(() => Promise.resolve(TradePageContent), { ssr: false });
