"use client";

import { useMemo } from "react";
import { Trade } from "./useTradeHistory";

export interface DailyPnL {
  date: string; // YYYY-MM-DD
  pnl: number; // Cumulative PnL in cents
  trades: number;
}

export interface Analytics {
  // Summary stats
  totalTrades: number;
  totalPnL: number; // in cents
  winningTrades: number;
  losingTrades: number;
  winRate: number; // percentage

  // Trade details
  avgWin: number; // in cents
  avgLoss: number; // in cents
  largestWin: number;
  largestLoss: number;
  profitFactor: number; // gross profit / gross loss

  // Holding period
  avgHoldingPeriod: number; // in minutes
  shortestHold: number;
  longestHold: number;

  // Best/worst trades
  bestTrade: Trade | null;
  worstTrade: Trade | null;

  // Time series
  dailyPnL: DailyPnL[];
  cumulativePnL: { timestamp: number; pnl: number }[];

  // By side
  longStats: { trades: number; pnl: number; winRate: number };
  shortStats: { trades: number; pnl: number; winRate: number };
}

export function useAnalytics(trades: Trade[]): Analytics {
  return useMemo(() => {
    // Filter to only closed trades (trades with PnL)
    const closedTrades = trades.filter((t) => t.action === "close" && t.pnl !== undefined);

    if (closedTrades.length === 0) {
      return getEmptyAnalytics();
    }

    // Basic stats
    const totalTrades = closedTrades.length;
    const totalPnL = closedTrades.reduce((sum, t) => sum + (t.pnl || 0), 0);

    const winningTrades = closedTrades.filter((t) => (t.pnl || 0) > 0);
    const losingTrades = closedTrades.filter((t) => (t.pnl || 0) < 0);
    const winRate = (winningTrades.length / totalTrades) * 100;

    // Win/loss averages
    const grossProfit = winningTrades.reduce((sum, t) => sum + (t.pnl || 0), 0);
    const grossLoss = Math.abs(losingTrades.reduce((sum, t) => sum + (t.pnl || 0), 0));
    const avgWin = winningTrades.length > 0 ? grossProfit / winningTrades.length : 0;
    const avgLoss = losingTrades.length > 0 ? grossLoss / losingTrades.length : 0;

    // Largest win/loss
    const pnls = closedTrades.map((t) => t.pnl || 0);
    const largestWin = Math.max(...pnls, 0);
    const largestLoss = Math.min(...pnls, 0);

    // Profit factor
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

    // Best/worst trades
    const sortedByPnl = [...closedTrades].sort((a, b) => (b.pnl || 0) - (a.pnl || 0));
    const bestTrade = sortedByPnl[0] || null;
    const worstTrade = sortedByPnl[sortedByPnl.length - 1] || null;

    // Holding periods (match open and close trades)
    const holdingPeriods = calculateHoldingPeriods(trades);
    const avgHoldingPeriod = holdingPeriods.length > 0
      ? holdingPeriods.reduce((sum, h) => sum + h, 0) / holdingPeriods.length
      : 0;
    const shortestHold = holdingPeriods.length > 0 ? Math.min(...holdingPeriods) : 0;
    const longestHold = holdingPeriods.length > 0 ? Math.max(...holdingPeriods) : 0;

    // Daily PnL
    const dailyPnL = calculateDailyPnL(closedTrades);

    // Cumulative PnL time series
    const cumulativePnL = calculateCumulativePnL(closedTrades);

    // Stats by side
    const longTrades = closedTrades.filter((t) => t.side === "long");
    const shortTrades = closedTrades.filter((t) => t.side === "short");

    const longStats = {
      trades: longTrades.length,
      pnl: longTrades.reduce((sum, t) => sum + (t.pnl || 0), 0),
      winRate: longTrades.length > 0
        ? (longTrades.filter((t) => (t.pnl || 0) > 0).length / longTrades.length) * 100
        : 0,
    };

    const shortStats = {
      trades: shortTrades.length,
      pnl: shortTrades.reduce((sum, t) => sum + (t.pnl || 0), 0),
      winRate: shortTrades.length > 0
        ? (shortTrades.filter((t) => (t.pnl || 0) > 0).length / shortTrades.length) * 100
        : 0,
    };

    return {
      totalTrades,
      totalPnL,
      winningTrades: winningTrades.length,
      losingTrades: losingTrades.length,
      winRate,
      avgWin,
      avgLoss,
      largestWin,
      largestLoss,
      profitFactor,
      avgHoldingPeriod,
      shortestHold,
      longestHold,
      bestTrade,
      worstTrade,
      dailyPnL,
      cumulativePnL,
      longStats,
      shortStats,
    };
  }, [trades]);
}

function getEmptyAnalytics(): Analytics {
  return {
    totalTrades: 0,
    totalPnL: 0,
    winningTrades: 0,
    losingTrades: 0,
    winRate: 0,
    avgWin: 0,
    avgLoss: 0,
    largestWin: 0,
    largestLoss: 0,
    profitFactor: 0,
    avgHoldingPeriod: 0,
    shortestHold: 0,
    longestHold: 0,
    bestTrade: null,
    worstTrade: null,
    dailyPnL: [],
    cumulativePnL: [],
    longStats: { trades: 0, pnl: 0, winRate: 0 },
    shortStats: { trades: 0, pnl: 0, winRate: 0 },
  };
}

function calculateHoldingPeriods(trades: Trade[]): number[] {
  const periods: number[] = [];

  // Group trades by market and position
  const openTrades = trades.filter((t) => t.action === "open");
  const closeTrades = trades.filter((t) => t.action === "close");

  // For each close trade, find matching open trade
  for (const close of closeTrades) {
    // Find the most recent open trade for the same market and side before this close
    const matchingOpens = openTrades.filter(
      (open) =>
        open.marketId === close.marketId &&
        open.side === close.side &&
        open.timestamp < close.timestamp
    );

    if (matchingOpens.length > 0) {
      // Use the most recent open
      const open = matchingOpens.sort((a, b) => b.timestamp - a.timestamp)[0];
      const holdingMinutes = (close.timestamp - open.timestamp) / (1000 * 60);
      periods.push(holdingMinutes);
    }
  }

  return periods;
}

function calculateDailyPnL(closedTrades: Trade[]): DailyPnL[] {
  const dailyMap = new Map<string, { pnl: number; trades: number }>();

  for (const trade of closedTrades) {
    const date = new Date(trade.timestamp).toISOString().split("T")[0];
    const existing = dailyMap.get(date) || { pnl: 0, trades: 0 };
    dailyMap.set(date, {
      pnl: existing.pnl + (trade.pnl || 0),
      trades: existing.trades + 1,
    });
  }

  // Convert to array and sort by date
  const result: DailyPnL[] = [];
  let cumulativePnl = 0;

  const sortedDates = Array.from(dailyMap.keys()).sort();
  for (const date of sortedDates) {
    const data = dailyMap.get(date)!;
    cumulativePnl += data.pnl;
    result.push({
      date,
      pnl: cumulativePnl,
      trades: data.trades,
    });
  }

  return result;
}

function calculateCumulativePnL(closedTrades: Trade[]): { timestamp: number; pnl: number }[] {
  // Sort by timestamp
  const sorted = [...closedTrades].sort((a, b) => a.timestamp - b.timestamp);

  const result: { timestamp: number; pnl: number }[] = [];
  let cumulative = 0;

  for (const trade of sorted) {
    cumulative += trade.pnl || 0;
    result.push({
      timestamp: trade.timestamp,
      pnl: cumulative,
    });
  }

  return result;
}

export default useAnalytics;
