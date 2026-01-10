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

// Client-only portfolio content
function PortfolioContent() {
  const { connected, publicKey } = useWallet();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);
  const {
    positions: onChainPositions,
    markets,
    loading,
    error,
    fetchPositions,
  } = usePositions();
  const { closePosition, addMargin, loading: tradingLoading } = useTrading();

  const [txStatus, setTxStatus] = useState<{
    type: "success" | "error" | null;
    message: string;
  }>({ type: null, message: "" });

  const positions: Position[] = onChainPositions.map((p) => ({
    publicKey: p.publicKey,
    marketId: `Market #${p.marketIndex}`,
    side: p.side,
    size: p.size,
    entryPrice: p.entryPrice,
    leverage: p.leverage,
    collateral: p.collateral * 1_000_000,
    liquidationPrice: p.liquidationPrice,
    unrealizedPnl: p.unrealizedPnl * 1_000_000,
    marginRatio: p.marginRatio,
  }));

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

        const tx = await closePosition({
          marketIndex: onChainPos.marketIndex,
          size: 0,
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
    [onChainPositions, closePosition, fetchPositions]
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

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">Portfolio</h1>
          <div className="flex items-center gap-2 text-text-secondary">
            <span className="status-dot status-active" />
            <span className="font-mono text-sm">
              {publicKey?.toBase58().slice(0, 8)}...
              {publicKey?.toBase58().slice(-8)}
            </span>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
          <div className="stat-card">
            <div className="text-sm text-text-muted mb-1">Total Collateral</div>
            <div className="text-2xl font-bold text-white font-mono">
              {formatDollars((totalCollateral / 1_000_000) * 100)}
            </div>
          </div>
          <div className="stat-card">
            <div className="text-sm text-text-muted mb-1">Unrealized PnL</div>
            <div
              className={`text-2xl font-bold font-mono ${
                totalPnl >= 0 ? "text-profit" : "text-loss"
              }`}
            >
              {totalPnl >= 0 ? "+" : ""}
              {formatDollars((totalPnl / 1_000_000) * 100)}
            </div>
          </div>
          <div className="stat-card">
            <div className="text-sm text-text-muted mb-1">PnL %</div>
            <div
              className={`text-2xl font-bold font-mono ${
                totalPnlPercent >= 0 ? "text-profit" : "text-loss"
              }`}
            >
              {totalPnlPercent >= 0 ? "+" : ""}
              {totalPnlPercent.toFixed(2)}%
            </div>
          </div>
          <div className="stat-card">
            <div className="text-sm text-text-muted mb-1">Open Positions</div>
            <div className="text-2xl font-bold text-white font-mono">
              {positions.length}
            </div>
          </div>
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
                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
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
                    currentPrice={position.entryPrice}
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
                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
              />
            </svg>
            Trade History
          </h2>
          <div className="glass-card rounded-2xl overflow-hidden">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Side</th>
                  <th>Size</th>
                  <th>Price</th>
                  <th>PnL</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td
                    colSpan={6}
                    className="text-center py-12 text-text-muted"
                  >
                    No trade history yet
                  </td>
                </tr>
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
