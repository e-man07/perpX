"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { OrderForm } from "@/components/trading/OrderForm";
import { PositionCard } from "@/components/trading/PositionCard";
import { ConditionalOrderForm } from "@/components/trading/ConditionalOrderForm";
import dynamic from "next/dynamic";
import { useTrading } from "@/hooks/useTrading";
import { usePositions, OnChainPosition } from "@/hooks/usePositions";
import { useTradeHistory } from "@/hooks/useTradeHistory";
import { useConditionalOrders, OrderType } from "@/hooks/useConditionalOrders";
import { useWallet } from "@solana/wallet-adapter-react";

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
import { formatPrice, formatDollars, MARKET_CATEGORIES, getMarketIndex, isMarketSynced } from "@/lib/constants";
import { fetchKalshiMarket, mapKalshiMarket } from "@/lib/kalshi";

function TradePageContent() {
  const params = useParams();
  const marketId = params.marketId as string;
  const { publicKey } = useWallet();

  // State
  const [market, setMarket] = useState<Market | null>(null);
  const [loading, setLoading] = useState(true);
  const [txStatus, setTxStatus] = useState<{ type: "success" | "error" | null; message: string }>({ type: null, message: "" });

  // Trading hooks for on-chain operations
  const { openPosition, closePosition, addMargin, removeMargin, loading: tradingLoading, error: tradingError, connected } = useTrading();
  const { positions, fetchPositions } = usePositions();
  const { recordOpenPosition, recordClosePosition } = useTradeHistory(publicKey?.toBase58());

  // Get on-chain market index from registry (must be before callbacks that use it)
  const marketIndex = getMarketIndex(marketId);
  const isSynced = isMarketSynced(marketId);

  // Handle conditional order trigger (auto-close position)
  const handleOrderTrigger = useCallback(async (order: any) => {
    if (marketIndex === undefined) return null;

    try {
      const tx = await closePosition({
        marketIndex: marketIndex,
        size: 0, // Close all
      });

      // Record the trade in history
      if (market) {
        await recordClosePosition({
          marketId: market.marketId || marketId,
          side: order.side,
          size: order.size,
          price: order.triggerPrice,
          pnl: 0, // Actual PnL calculated on-chain
          txSignature: tx,
        });
      }

      // Refresh positions
      await fetchPositions();
      return tx;
    } catch (error) {
      console.error("Failed to execute conditional order:", error);
      return null;
    }
  }, [closePosition, market, marketId, marketIndex, fetchPositions, recordClosePosition]);

  // Conditional orders hook
  const {
    orders: conditionalOrders,
    pendingOrders,
    createOrder: createConditionalOrder,
    cancelOrder: cancelConditionalOrder,
    updatePrice: updateConditionalOrderPrice,
    getPositionOrders,
  } = useConditionalOrders({
    walletAddress: publicKey?.toBase58(),
    onTrigger: handleOrderTrigger,
  });

  // Find user's position for this market
  const userPosition = marketIndex !== undefined
    ? positions.find((p) => p.marketIndex === marketIndex)
    : undefined;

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

  // Update conditional orders when price changes
  useEffect(() => {
    if (market && market.markPrice > 0) {
      updateConditionalOrderPrice(market.marketId, market.markPrice);
    }
  }, [market?.markPrice, market?.marketId, updateConditionalOrderPrice]);

  const handleOpenPosition = useCallback(async (orderParams: any) => {
    if (!market || marketIndex === undefined) return;

    try {
      setTxStatus({ type: null, message: "" });

      // Pass the current Kalshi market price as the entry price
      const tx = await openPosition({
        marketIndex: marketIndex,
        side: orderParams.side,
        size: orderParams.size,
        leverage: orderParams.leverage,
        collateral: orderParams.collateral / 1_000_000, // Convert back from base units
        price: market.markPrice, // Use current Kalshi price as entry price
        maxPrice: orderParams.side === "long" ? market.markPrice + 5 : undefined,
        minPrice: orderParams.side === "short" ? market.markPrice - 5 : undefined,
      });

      // Record the trade in history
      await recordOpenPosition({
        marketId: market.marketId || marketId,
        side: orderParams.side,
        size: orderParams.size,
        price: market.markPrice,
        txSignature: tx,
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
  }, [market, marketIndex, marketId, openPosition, fetchPositions, recordOpenPosition, isSynced]);

  const handleClosePosition = useCallback(async (position: Position | OnChainPosition) => {
    if (marketIndex === undefined) return;

    try {
      setTxStatus({ type: null, message: "" });

      // Calculate PnL before closing
      const entryPrice = position.entryPrice;
      const currentPrice = market?.markPrice || entryPrice;
      const priceDiff = currentPrice - entryPrice;
      const side = "side" in position ? position.side : (position as OnChainPosition).side;
      const size = "size" in position ? position.size : (position as OnChainPosition).size;
      const pnlCents = side === "long"
        ? priceDiff * size
        : -priceDiff * size;

      const tx = await closePosition({
        marketIndex: marketIndex,
        size: 0, // Close all
      });

      // Record the trade in history
      await recordClosePosition({
        marketId: market?.marketId || marketId,
        side,
        size,
        price: currentPrice,
        pnl: pnlCents,
        txSignature: tx,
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
  }, [market, marketIndex, marketId, closePosition, fetchPositions, recordClosePosition]);

  const handleAddMargin = useCallback(async (position: Position, amount: number) => {
    if (marketIndex === undefined) return;

    try {
      setTxStatus({ type: null, message: "" });

      // amount is already in USDC (e.g., 1 = 1 USDC)
      const tx = await addMargin(marketIndex, amount);

      setTxStatus({
        type: "success",
        message: `Margin added! TX: ${tx.slice(0, 8)}...${tx.slice(-8)}`
      });

      // Refresh positions
      await fetchPositions();
    } catch (error: any) {
      console.error("Failed to add margin:", error);
      setTxStatus({
        type: "error",
        message: error.message || "Failed to add margin"
      });
    }
  }, [marketIndex, addMargin, fetchPositions]);

  const handleRemoveMargin = useCallback(async (position: Position, amount: number) => {
    if (marketIndex === undefined) return;

    try {
      setTxStatus({ type: null, message: "" });

      // amount is already in USDC (e.g., 1 = 1 USDC)
      const tx = await removeMargin(marketIndex, amount);

      setTxStatus({
        type: "success",
        message: `Margin removed! TX: ${tx.slice(0, 8)}...${tx.slice(-8)}`
      });

      // Refresh positions
      await fetchPositions();
    } catch (error: any) {
      console.error("Failed to remove margin:", error);
      setTxStatus({
        type: "error",
        message: error.message || "Failed to remove margin"
      });
    }
  }, [marketIndex, removeMargin, fetchPositions]);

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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-8">
      {/* Transaction Status Toast */}
      {txStatus.type && (
        <div
          className={`fixed top-16 sm:top-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-50 px-4 py-3 rounded-lg shadow-lg transition-all ${
            txStatus.type === "success"
              ? "bg-green-500/90 text-white"
              : "bg-red-500/90 text-white"
          }`}
        >
          <div className="flex items-center gap-2">
            {txStatus.type === "success" ? (
              <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            ) : (
              <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            )}
            <span className="text-sm truncate">{txStatus.message}</span>
          </div>
        </div>
      )}

      {/* Breadcrumb */}
      <div className="mb-4 sm:mb-6">
        <Link href="/" className="text-gray-400 hover:text-white text-sm inline-flex items-center gap-1">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          Markets
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-4 sm:space-y-6 order-2 lg:order-1">
          {/* Market Header */}
          <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 mb-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-2">
                  <span
                    className={`text-xs font-medium px-2 py-1 rounded-full ${category.color} text-white`}
                  >
                    {category.label}
                  </span>
                  <a
                    href={`https://kalshi.com/markets/${market.marketId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] font-medium text-kalshi bg-kalshi/10 border border-kalshi/30 px-2 py-0.5 rounded hover:bg-kalshi/20 transition-colors"
                  >
                    View on Kalshi
                  </a>
                </div>
                <h1 className="text-xl sm:text-2xl font-bold text-white mb-1 sm:mb-2 break-words">
                  {market.title}
                </h1>
                <p className="text-gray-400 text-xs sm:text-sm truncate">{market.marketId}</p>
              </div>
              <div className="text-left sm:text-right flex-shrink-0">
                <div className="text-2xl sm:text-3xl font-bold text-white">
                  {formatPrice(market.markPrice)}
                </div>
                <div className="text-xs sm:text-sm text-gray-400">YES Price</div>
              </div>
            </div>

            {/* Market Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 pt-4 border-t border-gray-700">
              <div>
                <div className="text-xs sm:text-sm text-gray-400">Time Left</div>
                <div className="text-base sm:text-lg font-medium text-white">{timeRemaining}</div>
              </div>
              <div>
                <div className="text-xs sm:text-sm text-gray-400">24h Vol</div>
                <div className="text-base sm:text-lg font-medium text-white">
                  {formatDollars(market.volume24h)}
                </div>
              </div>
              <div>
                <div className="text-xs sm:text-sm text-gray-400">Open Int.</div>
                <div className="text-base sm:text-lg font-medium text-white">
                  {formatDollars(market.openInterest)}
                </div>
              </div>
              <div>
                <div className="text-xs sm:text-sm text-gray-400">Status</div>
                <div className="text-base sm:text-lg font-medium text-green-400 capitalize">
                  {market.status}
                </div>
              </div>
            </div>
          </div>

          {/* Price Chart */}
          <MarketChart currentPrice={market.markPrice} marketId={market.marketId} />

          {/* User Position */}
          {positionForCard && (
            <div className="space-y-4">
              <h3 className="text-lg font-medium text-white">Your Position</h3>
              <PositionCard
                position={positionForCard}
                currentPrice={market.markPrice}
                onClose={() => handleClosePosition(positionForCard)}
                onAddMargin={handleAddMargin}
                onRemoveMargin={handleRemoveMargin}
              />

              {/* Conditional Orders (Stop Loss / Take Profit) */}
              <ConditionalOrderForm
                marketId={market.marketId}
                positionPublicKey={positionForCard.publicKey}
                side={positionForCard.side}
                size={positionForCard.size}
                entryPrice={positionForCard.entryPrice}
                currentPrice={market.markPrice}
                liquidationPrice={positionForCard.liquidationPrice}
                existingOrders={getPositionOrders(positionForCard.publicKey)}
                onCreateOrder={async (params) => {
                  return createConditionalOrder({
                    marketId: market.marketId,
                    positionPublicKey: positionForCard.publicKey,
                    orderType: params.orderType,
                    triggerPrice: params.triggerPrice,
                    side: positionForCard.side,
                    size: params.size,
                  });
                }}
                onCancelOrder={cancelConditionalOrder}
              />
            </div>
          )}

          {/* Market Info */}
          <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-6">
            <h3 className="text-lg font-medium text-white mb-4">About This Market</h3>
            <div className="space-y-4 text-gray-300">
              <p>
                This is a <span className="text-kalshi font-medium">Kalshi</span> prediction market
                available for leveraged trading on perpX. Go long (betting YES) or short (betting NO)
                with up to 40x leverage.
              </p>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-gray-500">Source:</span>{" "}
                  <a
                    href={`https://kalshi.com/markets/${market.marketId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-kalshi hover:underline"
                  >
                    Kalshi
                  </a>
                </div>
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
                <div>
                  <span className="text-gray-500">Price Source:</span>{" "}
                  <span className="text-white">Kalshi Live</span>
                </div>
              </div>
              <p className="text-xs text-gray-500 pt-2 border-t border-gray-700">
                Prices are derived from Kalshi&apos;s live market data. Settlement is based on
                Kalshi&apos;s official market resolution.
              </p>
            </div>
          </div>
        </div>

        {/* Order Form Sidebar */}
        <div className="lg:col-span-1 order-1 lg:order-2">
          <div className="lg:sticky lg:top-20">
            <h3 className="text-base sm:text-lg font-medium text-white mb-3 sm:mb-4">Place Order</h3>

            {/* Not Synced Warning */}
            {!isSynced && (
              <div className="mb-4 p-4 bg-yellow-500/10 border border-yellow-500/30 rounded-xl">
                <div className="flex items-start gap-3">
                  <svg className="w-5 h-5 text-yellow-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <div>
                    <div className="text-yellow-500 font-medium text-sm">Market Not Available for Trading</div>
                    <div className="text-yellow-500/70 text-xs mt-1">
                      This market hasn&apos;t been synced to on-chain yet. Admin needs to run the sync script.
                    </div>
                  </div>
                </div>
              </div>
            )}

            <OrderForm market={market} onSubmit={isSynced ? handleOpenPosition : undefined} />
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
