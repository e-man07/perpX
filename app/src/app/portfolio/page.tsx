"use client";

import { useEffect, useState, useCallback } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import Link from "next/link";
import { PositionCard } from "@/components/trading/PositionCard";
import { Position, useMarketStore } from "@/stores/marketStore";
import { formatDollars } from "@/lib/constants";
import { usePositions, OnChainPosition } from "@/hooks/usePositions";
import { useTrading } from "@/hooks/useTrading";

export default function PortfolioPage() {
  const { connected, publicKey } = useWallet();

  // On-chain hooks
  const { positions: onChainPositions, markets, loading, error, fetchPositions } = usePositions();
  const { closePosition, addMargin, loading: tradingLoading } = useTrading();

  const [txStatus, setTxStatus] = useState<{ type: "success" | "error" | null; message: string }>({ type: null, message: "" });

  // Convert on-chain positions to Position format
  const positions: Position[] = onChainPositions.map((p) => ({
    publicKey: p.publicKey,
    marketId: `Market #${p.marketIndex}`, // Will be replaced with actual market ID when we have market mapping
    side: p.side,
    size: p.size,
    entryPrice: p.entryPrice,
    leverage: p.leverage,
    collateral: p.collateral * 1_000_000, // Convert to base units for display
    liquidationPrice: p.liquidationPrice,
    unrealizedPnl: p.unrealizedPnl * 1_000_000,
    marginRatio: p.marginRatio,
  }));

  // Clear tx status after 5 seconds
  useEffect(() => {
    if (txStatus.type) {
      const timer = setTimeout(() => setTxStatus({ type: null, message: "" }), 5000);
      return () => clearTimeout(timer);
    }
  }, [txStatus]);

  const handleClosePosition = useCallback(async (position: Position) => {
    try {
      setTxStatus({ type: null, message: "" });

      // Find the on-chain position to get market index
      const onChainPos = onChainPositions.find((p) => p.publicKey === position.publicKey);
      if (!onChainPos) return;

      const tx = await closePosition({
        marketIndex: onChainPos.marketIndex,
        size: 0, // Close all
      });

      setTxStatus({
        type: "success",
        message: `Position closed! TX: ${tx.slice(0, 8)}...${tx.slice(-8)}`
      });

      await fetchPositions();
    } catch (error: any) {
      setTxStatus({
        type: "error",
        message: error.message || "Failed to close position"
      });
    }
  }, [onChainPositions, closePosition, fetchPositions]);

  const handleAddMargin = useCallback(async (position: Position, amount: number) => {
    try {
      setTxStatus({ type: null, message: "" });

      const onChainPos = onChainPositions.find((p) => p.publicKey === position.publicKey);
      if (!onChainPos) return;

      const tx = await addMargin(onChainPos.marketIndex, amount);

      setTxStatus({
        type: "success",
        message: `Margin added! TX: ${tx.slice(0, 8)}...${tx.slice(-8)}`
      });

      await fetchPositions();
    } catch (error: any) {
      setTxStatus({
        type: "error",
        message: error.message || "Failed to add margin"
      });
    }
  }, [onChainPositions, addMargin, fetchPositions]);

  // Calculate totals
  const totalCollateral = positions.reduce((sum, p) => sum + p.collateral, 0);
  const totalPnl = positions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
  const totalPnlPercent = totalCollateral > 0 ? (totalPnl / totalCollateral) * 100 : 0;

  if (!connected) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="text-center py-20">
          <div className="w-20 h-20 bg-gray-800/50 rounded-full flex items-center justify-center mx-auto mb-6">
            <svg
              className="w-10 h-10 text-gray-500"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z"
              />
            </svg>
          </div>
          <h2 className="text-2xl font-bold text-white mb-4">Connect Your Wallet</h2>
          <p className="text-gray-400 mb-6 max-w-md mx-auto">
            Connect your Solana wallet to view your positions and trading history.
          </p>
          <WalletMultiButton className="!bg-purple-600 hover:!bg-purple-700 !rounded-lg !h-12" />
        </div>
      </div>
    );
  }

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

      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-white mb-2">Portfolio</h1>
        <p className="text-gray-400">
          Wallet: {publicKey?.toBase58().slice(0, 8)}...{publicKey?.toBase58().slice(-8)}
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4">
          <div className="text-sm text-gray-400 mb-1">Total Collateral</div>
          <div className="text-2xl font-bold text-white">
            {formatDollars((totalCollateral / 1_000_000) * 100)}
          </div>
        </div>
        <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4">
          <div className="text-sm text-gray-400 mb-1">Unrealized PnL</div>
          <div
            className={`text-2xl font-bold ${
              totalPnl >= 0 ? "text-green-400" : "text-red-400"
            }`}
          >
            {totalPnl >= 0 ? "+" : ""}
            {formatDollars((totalPnl / 1_000_000) * 100)}
          </div>
        </div>
        <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4">
          <div className="text-sm text-gray-400 mb-1">PnL %</div>
          <div
            className={`text-2xl font-bold ${
              totalPnlPercent >= 0 ? "text-green-400" : "text-red-400"
            }`}
          >
            {totalPnlPercent >= 0 ? "+" : ""}
            {totalPnlPercent.toFixed(2)}%
          </div>
        </div>
        <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4">
          <div className="text-sm text-gray-400 mb-1">Open Positions</div>
          <div className="text-2xl font-bold text-white">{positions.length}</div>
        </div>
      </div>

      {/* Positions */}
      <div>
        <h2 className="text-xl font-bold text-white mb-4">Open Positions</h2>

        {loading ? (
          <div className="text-center py-12">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-500 mx-auto"></div>
            <p className="text-gray-400 mt-4">Loading positions...</p>
          </div>
        ) : positions.length === 0 ? (
          <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-8 text-center">
            <div className="w-16 h-16 bg-gray-700/50 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg
                className="w-8 h-8 text-gray-500"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </div>
            <h3 className="text-lg font-medium text-white mb-2">No Open Positions</h3>
            <p className="text-gray-400 mb-4">
              You don&apos;t have any open positions yet.
            </p>
            <Link
              href="/"
              className="inline-flex items-center px-4 py-2 bg-purple-500 hover:bg-purple-600 text-white rounded-lg transition-colors"
            >
              Explore Markets
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {positions.map((position) => (
              <div key={position.publicKey}>
                <Link
                  href={`/trade/${position.marketId}`}
                  className="text-sm text-gray-400 hover:text-white mb-2 inline-block"
                >
                  {position.marketId} →
                </Link>
                <PositionCard
                  position={position}
                  currentPrice={position.entryPrice} // Use entry price as fallback, real price would come from market data
                  onClose={handleClosePosition}
                  onAddMargin={handleAddMargin}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Trade History */}
      <div className="mt-8">
        <h2 className="text-xl font-bold text-white mb-4">Trade History</h2>
        <div className="bg-gray-800/50 border border-gray-700 rounded-xl overflow-hidden">
          <table className="w-full">
            <thead className="bg-gray-700/50">
              <tr className="text-left text-sm text-gray-400">
                <th className="px-4 py-3">Market</th>
                <th className="px-4 py-3">Side</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">PnL</th>
                <th className="px-4 py-3">Time</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              <tr className="border-t border-gray-700">
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                  No trade history yet
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
