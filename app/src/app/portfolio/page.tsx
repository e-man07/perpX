"use client";

import { useEffect, useState, useCallback } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { PositionCard } from "@/components/trading/PositionCard";
import { Position, useMarketStore } from "@/stores/marketStore";
import { formatDollars } from "@/lib/constants";
import { usePositions, OnChainPosition } from "@/hooks/usePositions";
import { useTrading } from "@/hooks/useTrading";
import { CustomWalletButton } from "@/components/CustomWalletButton";
import { useNotifications } from "@/hooks/useNotifications";
import { useTradeHistory, Trade } from "@/hooks/useTradeHistory";
import { useAnalytics } from "@/hooks/useAnalytics";
import { AnalyticsDashboard } from "@/components/portfolio/AnalyticsDashboard";

// Client-only portfolio content
function PortfolioContent() {
  const { connected, publicKey } = useWallet();
  const [mounted, setMounted] = useState(false);
  const {
    permission: notifPermission,
    requestPermission,
    notifyLiquidationRisk,
    clearNotificationState,
    isSupported: notifSupported,
  } = useNotifications();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Request notification permission when connected
  useEffect(() => {
    if (connected && notifSupported && notifPermission === "default") {
      // Auto-request after 2 seconds of being on page
      const timer = setTimeout(() => {
        requestPermission();
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [connected, notifSupported, notifPermission, requestPermission]);

  const {
    positions: onChainPositions,
    markets,
    loading,
    error,
    fetchPositions,
  } = usePositions();
  const { closePosition, addMargin, loading: tradingLoading } = useTrading();
  const { trades, loading: tradesLoading, recordClosePosition } = useTradeHistory(publicKey?.toBase58());
  const analytics = useAnalytics(trades);

  const [txStatus, setTxStatus] = useState<{
    type: "success" | "error" | null;
    message: string;
  }>({ type: null, message: "" });

  const positions: Position[] = onChainPositions.map((p) => {
    // Calculate real-time PnL based on current price
    const priceDiff = p.currentPrice - p.entryPrice;
    const realTimePnl = p.side === "long"
      ? (priceDiff * p.size) / 100
      : (-priceDiff * p.size) / 100;

    // Clean up marketId - if it's a long number or invalid, show a friendly name
    let displayMarketId = p.marketId;
    if (!displayMarketId || displayMarketId.length > 30 || /^\d+$/.test(displayMarketId)) {
      // Fallback to a friendly name based on market index
      displayMarketId = `Position #${p.marketIndex + 1}`;
    }

    return {
      publicKey: p.publicKey,
      marketId: displayMarketId,
      side: p.side,
      size: p.size,
      entryPrice: p.entryPrice,
      currentPrice: p.currentPrice,
      leverage: p.leverage,
      collateral: p.collateral * 1_000_000,
      liquidationPrice: p.liquidationPrice,
      unrealizedPnl: realTimePnl * 1_000_000, // Real-time PnL
      marginRatio: p.marginRatio,
    };
  });

  useEffect(() => {
    if (txStatus.type) {
      const timer = setTimeout(
        () => setTxStatus({ type: null, message: "" }),
        5000
      );
      return () => clearTimeout(timer);
    }
  }, [txStatus]);

  const handleClosePosition = useCallback(
    async (position: Position) => {
      try {
        setTxStatus({ type: null, message: "" });

        const onChainPos = onChainPositions.find(
          (p) => p.publicKey === position.publicKey
        );
        if (!onChainPos) return;

        // Calculate PnL before closing
        const currentPrice = position.currentPrice || position.entryPrice;
        const priceDiff = currentPrice - position.entryPrice;
        const pnlCents = position.side === "long"
          ? priceDiff * position.size
          : -priceDiff * position.size;

        const tx = await closePosition({
          marketIndex: onChainPos.marketIndex,
          size: 0,
        });

        // Record the trade in history
        await recordClosePosition({
          marketId: position.marketId,
          side: position.side,
          size: position.size,
          price: currentPrice,
          pnl: pnlCents,
          txSignature: tx,
        });

        setTxStatus({
          type: "success",
          message: `Position closed! TX: ${tx.slice(0, 8)}...${tx.slice(-8)}`,
        });

        await fetchPositions();
      } catch (error: any) {
        setTxStatus({
          type: "error",
          message: error.message || "Failed to close position",
        });
      }
    },
    [onChainPositions, closePosition, fetchPositions, recordClosePosition]
  );

  const handleAddMargin = useCallback(
    async (position: Position, amount: number) => {
      try {
        setTxStatus({ type: null, message: "" });

        const onChainPos = onChainPositions.find(
          (p) => p.publicKey === position.publicKey
        );
        if (!onChainPos) return;

        const tx = await addMargin(onChainPos.marketIndex, amount);

        setTxStatus({
          type: "success",
          message: `Margin added! TX: ${tx.slice(0, 8)}...${tx.slice(-8)}`,
        });

        await fetchPositions();
      } catch (error: any) {
        setTxStatus({
          type: "error",
          message: error.message || "Failed to add margin",
        });
      }
    },
    [onChainPositions, addMargin, fetchPositions]
  );

  const totalCollateral = positions.reduce((sum, p) => sum + p.collateral, 0);
  const totalPnl = positions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
  const totalPnlPercent =
    totalCollateral > 0 ? (totalPnl / totalCollateral) * 100 : 0;

  // Monitor positions for liquidation risk and send notifications
  useEffect(() => {
    positions.forEach((position) => {
      const isLong = position.side === "long";
      const currentPrice = position.currentPrice || position.entryPrice;
      const distanceToLiq = isLong
        ? currentPrice - position.liquidationPrice
        : position.liquidationPrice - currentPrice;

      const marginHealthPercent = position.marginRatio / 100;
      const isInDanger = distanceToLiq < 10 || marginHealthPercent < 3;

      if (isInDanger) {
        notifyLiquidationRisk(position.publicKey, position.marketId, distanceToLiq);
      } else if (distanceToLiq > 20 && marginHealthPercent > 5) {
        // Position is safe again, clear notification state
        clearNotificationState(position.publicKey);
      }
    });
  }, [positions, notifyLiquidationRisk, clearNotificationState]);

  // Count positions at risk for summary
  const positionsAtRisk = positions.filter((p) => {
    const isLong = p.side === "long";
    const currentPrice = p.currentPrice || p.entryPrice;
    const distanceToLiq = isLong
      ? currentPrice - p.liquidationPrice
      : p.liquidationPrice - currentPrice;
    return distanceToLiq < 10 || p.marginRatio / 100 < 3;
  }).length;

  // Show loading state until mounted
  if (!mounted) {
    return (
      <div className="relative min-h-[80vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-kalshi"></div>
      </div>
    );
  }

  if (!connected) {
    return (
      <div className="relative min-h-[80vh]">
        <div className="grid-overlay" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
          <div className="glass-card rounded-3xl p-12 text-center max-w-lg mx-auto">
            <div className="w-20 h-20 bg-surface-50 rounded-2xl flex items-center justify-center mx-auto mb-6">
              <svg
                className="w-10 h-10 text-kalshi"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z"
                />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-white mb-4">
              Connect Your Wallet
            </h2>
            <p className="text-text-secondary mb-8">
              Connect your Solana wallet to view your positions and trading
              history.
            </p>
            <CustomWalletButton />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen">
      <div className="grid-overlay" />

      {/* Toast Notification */}
      {txStatus.type && (
        <div className={`toast ${txStatus.type === "success" ? "toast-success" : "toast-error"}`}>
          <div className="flex items-center gap-2">
            {txStatus.type === "success" ? (
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
            ) : (
              <svg
                className="w-5 h-5"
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
            )}
            <span className="text-sm font-medium">{txStatus.message}</span>
          </div>
        </div>
      )}

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-8">
        {/* Header */}
        <div className="mb-6 sm:mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-white mb-2">Portfolio</h1>
          <div className="flex items-center gap-2 text-text-secondary">
            <span className="status-dot status-active" />
            <span className="font-mono text-xs sm:text-sm">
              {publicKey?.toBase58().slice(0, 6)}...
              {publicKey?.toBase58().slice(-6)}
            </span>
          </div>
        </div>

        {/* Notification Permission Banner */}
        {notifSupported && notifPermission === "default" && positions.length > 0 && (
          <div className="mb-6 p-4 bg-surface-50 border border-border rounded-xl flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-kalshi/10 rounded-lg flex items-center justify-center">
                <svg className="w-5 h-5 text-kalshi" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
              </div>
              <div>
                <div className="text-white text-sm font-medium">Enable Liquidation Alerts</div>
                <div className="text-text-muted text-xs">Get notified when positions approach liquidation</div>
              </div>
            </div>
            <button
              onClick={requestPermission}
              className="px-4 py-2 bg-kalshi hover:bg-kalshi-400 text-black text-sm font-semibold rounded-lg transition-colors"
            >
              Enable
            </button>
          </div>
        )}

        {/* Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-8">
          <div className="stat-card p-3 sm:p-4">
            <div className="text-xs sm:text-sm text-text-muted mb-1">Collateral</div>
            <div className="text-lg sm:text-2xl font-bold text-white font-mono">
              {formatDollars((totalCollateral / 1_000_000) * 100)}
            </div>
          </div>
          <div className="stat-card p-3 sm:p-4">
            <div className="text-xs sm:text-sm text-text-muted mb-1">Unrealized PnL</div>
            <div
              className={`text-lg sm:text-2xl font-bold font-mono ${
                totalPnl >= 0 ? "text-profit" : "text-loss"
              }`}
            >
              {totalPnl >= 0 ? "+" : ""}
              {formatDollars((totalPnl / 1_000_000) * 100)}
            </div>
          </div>
          <div className="stat-card p-3 sm:p-4">
            <div className="text-xs sm:text-sm text-text-muted mb-1">PnL %</div>
            <div
              className={`text-lg sm:text-2xl font-bold font-mono ${
                totalPnlPercent >= 0 ? "text-profit" : "text-loss"
              }`}
            >
              {totalPnlPercent >= 0 ? "+" : ""}
              {totalPnlPercent.toFixed(2)}%
            </div>
          </div>
          <div className="stat-card p-3 sm:p-4">
            <div className="text-xs sm:text-sm text-text-muted mb-1">Positions</div>
            <div className="text-lg sm:text-2xl font-bold text-white font-mono flex items-center gap-2 flex-wrap">
              {positions.length}
              {positionsAtRisk > 0 && (
                <span className="text-[10px] sm:text-xs bg-loss/20 text-loss px-1.5 sm:px-2 py-0.5 rounded-full animate-pulse">
                  {positionsAtRisk} risk
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Analytics Dashboard */}
        <div className="mb-12">
          <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg
              className="w-5 h-5 text-kalshi"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
              />
            </svg>
            Performance Analytics
          </h2>
          <AnalyticsDashboard analytics={analytics} />
        </div>

        {/* Positions */}
        <div className="mb-12">
          <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg
              className="w-5 h-5 text-kalshi"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z"
              />
            </svg>
            Open Positions
          </h2>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-20">
              <div className="relative w-16 h-16">
                <div className="absolute inset-0 rounded-full border-2 border-kalshi/20" />
                <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-kalshi animate-spin" />
              </div>
              <p className="text-text-muted mt-4">Loading positions...</p>
            </div>
          ) : positions.length === 0 ? (
            <div className="glass-card rounded-2xl p-12 text-center">
              <div className="w-16 h-16 bg-surface-50 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <svg
                  className="w-8 h-8 text-text-muted"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </div>
              <h3 className="text-lg font-semibold text-white mb-2">
                No Open Positions
              </h3>
              <p className="text-text-muted mb-6">
                You don&apos;t have any open positions yet.
              </p>
              <Link href="/" className="btn-primary inline-flex items-center gap-2">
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
                    d="M13 7l5 5m0 0l-5 5m5-5H6"
                  />
                </svg>
                Explore Markets
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {positions.map((position) => (
                <div key={position.publicKey} className="animate-fade-in">
                  <Link
                    href={`/trade/${position.marketId}`}
                    className="text-sm text-text-muted hover:text-kalshi mb-2 inline-flex items-center gap-1 transition-colors"
                  >
                    {position.marketId}
                    <svg
                      className="w-3.5 h-3.5"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 5l7 7-7 7"
                      />
                    </svg>
                  </Link>
                  <PositionCard
                    position={position}
                    currentPrice={position.currentPrice || position.entryPrice}
                    onClose={handleClosePosition}
                    onAddMargin={handleAddMargin}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Trade History */}
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg
              className="w-5 h-5 text-kalshi"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
              />
            </svg>
            Trade History
            {trades.length > 0 && (
              <span className="text-sm font-normal text-text-muted">({trades.length})</span>
            )}
          </h2>
          <div className="glass-card rounded-2xl overflow-hidden overflow-x-auto">
            <table className="data-table min-w-[600px] sm:min-w-0">
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Action</th>
                  <th>Side</th>
                  <th>Size</th>
                  <th>Price</th>
                  <th>PnL</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {tradesLoading ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-text-muted">
                      Loading trade history...
                    </td>
                  </tr>
                ) : trades.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-12 text-text-muted">
                      No trade history yet. Open and close positions to see your trades here.
                    </td>
                  </tr>
                ) : (
                  trades.slice(0, 20).map((trade) => (
                    <tr key={trade.id || trade.visibleId}>
                      <td className="font-mono text-sm">
                        {trade.marketId.length > 20
                          ? `${trade.marketId.slice(0, 20)}...`
                          : trade.marketId}
                      </td>
                      <td>
                        <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                          trade.action === "open"
                            ? "bg-blue-500/20 text-blue-400"
                            : "bg-purple-500/20 text-purple-400"
                        }`}>
                          {trade.action.toUpperCase()}
                        </span>
                      </td>
                      <td>
                        <span className={`font-medium ${
                          trade.side === "long" ? "text-profit" : "text-loss"
                        }`}>
                          {trade.side.toUpperCase()}
                        </span>
                      </td>
                      <td className="font-mono">{trade.size}</td>
                      <td className="font-mono">{trade.price}¢</td>
                      <td className={`font-mono ${
                        trade.pnl === undefined
                          ? "text-text-muted"
                          : trade.pnl >= 0
                            ? "text-profit"
                            : "text-loss"
                      }`}>
                        {trade.pnl !== undefined
                          ? `${trade.pnl >= 0 ? "+" : ""}$${(trade.pnl / 100).toFixed(2)}`
                          : "-"}
                      </td>
                      <td className="text-text-muted text-sm">
                        {new Date(trade.timestamp).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// Export dynamic wrapper to avoid SSR issues with wallet hooks
export default dynamic(() => Promise.resolve(PortfolioContent), { ssr: false });
