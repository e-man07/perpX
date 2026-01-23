"use client";

import { FC, useEffect, useRef } from "react";
import { createChart, ColorType, LineStyle } from "lightweight-charts";
import type { IChartApi } from "lightweight-charts";
import { Analytics } from "@/hooks/useAnalytics";
import { formatDollars } from "@/lib/constants";

interface Props {
  analytics: Analytics;
}

export const AnalyticsDashboard: FC<Props> = ({ analytics }) => {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  // PnL Chart
  useEffect(() => {
    if (!chartContainerRef.current || analytics.cumulativePnL.length === 0) return;

    // Clear existing chart
    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
    }
    chartContainerRef.current.innerHTML = "";

    let isMounted = true;

    // Dynamically import series types
    import("lightweight-charts").then(({ AreaSeries, LineSeries }) => {
      if (!chartContainerRef.current || !isMounted) return;

      // Create chart
      const chart = createChart(chartContainerRef.current, {
        layout: {
          background: { type: ColorType.Solid, color: "transparent" },
          textColor: "#9ca3af",
        },
        grid: {
          vertLines: { color: "rgba(255, 255, 255, 0.05)" },
          horzLines: { color: "rgba(255, 255, 255, 0.05)" },
        },
        width: chartContainerRef.current.clientWidth,
        height: 200,
        rightPriceScale: {
          borderColor: "rgba(255, 255, 255, 0.1)",
        },
        timeScale: {
          borderColor: "rgba(255, 255, 255, 0.1)",
          timeVisible: true,
        },
        crosshair: {
          horzLine: {
            color: "rgba(0, 210, 106, 0.3)",
            labelBackgroundColor: "#00D26A",
          },
          vertLine: {
            color: "rgba(0, 210, 106, 0.3)",
            labelBackgroundColor: "#00D26A",
          },
        },
      });

      chartRef.current = chart;

      // Add area series for PnL
      const areaSeries = chart.addSeries(AreaSeries, {
        lineColor: analytics.totalPnL >= 0 ? "#00D26A" : "#ef4444",
        topColor: analytics.totalPnL >= 0 ? "rgba(0, 210, 106, 0.3)" : "rgba(239, 68, 68, 0.3)",
        bottomColor: analytics.totalPnL >= 0 ? "rgba(0, 210, 106, 0.05)" : "rgba(239, 68, 68, 0.05)",
        lineWidth: 2,
        priceFormat: {
          type: "custom",
          formatter: (price: number) => `$${(price / 100).toFixed(2)}`,
        },
      });

      // Add baseline at 0
      const baselineSeries = chart.addSeries(LineSeries, {
        color: "rgba(255, 255, 255, 0.2)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      });

      // Convert cumulative PnL to chart data
      const chartData = analytics.cumulativePnL.map((point) => ({
        time: Math.floor(point.timestamp / 1000) as any,
        value: point.pnl,
      }));

      areaSeries.setData(chartData);

      // Set baseline data
      if (chartData.length > 0) {
        baselineSeries.setData([
          { time: chartData[0].time, value: 0 },
          { time: chartData[chartData.length - 1].time, value: 0 },
        ]);
      }

      chart.timeScale().fitContent();
    });

    // Handle resize
    const handleResize = () => {
      if (chartContainerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };

    window.addEventListener("resize", handleResize);

    return () => {
      isMounted = false;
      window.removeEventListener("resize", handleResize);
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
    };
  }, [analytics.cumulativePnL, analytics.totalPnL]);

  const formatHoldingTime = (minutes: number): string => {
    if (minutes < 60) return `${Math.round(minutes)}m`;
    if (minutes < 1440) return `${(minutes / 60).toFixed(1)}h`;
    return `${(minutes / 1440).toFixed(1)}d`;
  };

  const hasData = analytics.totalTrades > 0;

  if (!hasData) {
    return (
      <div className="glass-card rounded-2xl p-8 text-center">
        <div className="w-16 h-16 bg-surface-50 rounded-2xl flex items-center justify-center mx-auto mb-4">
          <svg className="w-8 h-8 text-text-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
              d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
        </div>
        <h3 className="text-lg font-semibold text-white mb-2">No Analytics Yet</h3>
        <p className="text-text-muted text-sm">
          Complete some trades to see your performance analytics here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* PnL Chart */}
      <div className="glass-card rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-white">Cumulative P&L</h3>
          <div className={`text-lg font-bold font-mono ${analytics.totalPnL >= 0 ? "text-profit" : "text-loss"}`}>
            {analytics.totalPnL >= 0 ? "+" : ""}{formatDollars(analytics.totalPnL)}
          </div>
        </div>
        <div ref={chartContainerRef} className="w-full" />
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        {/* Win Rate */}
        <div className="glass-card rounded-xl p-3 sm:p-4">
          <div className="text-[10px] sm:text-xs text-text-muted uppercase tracking-wider mb-2">Win Rate</div>
          <div className="flex items-end gap-2">
            <span className={`text-xl sm:text-2xl font-bold font-mono ${analytics.winRate >= 50 ? "text-profit" : "text-loss"}`}>
              {analytics.winRate.toFixed(1)}%
            </span>
          </div>
          <div className="mt-2 h-2 bg-surface-200 rounded-full overflow-hidden">
            <div
              className={`h-full ${analytics.winRate >= 50 ? "bg-profit" : "bg-loss"}`}
              style={{ width: `${Math.min(analytics.winRate, 100)}%` }}
            />
          </div>
          <div className="mt-2 text-[10px] sm:text-xs text-text-muted">
            {analytics.winningTrades}W / {analytics.losingTrades}L
          </div>
        </div>

        {/* Profit Factor */}
        <div className="glass-card rounded-xl p-3 sm:p-4">
          <div className="text-[10px] sm:text-xs text-text-muted uppercase tracking-wider mb-2">Profit Factor</div>
          <div className={`text-xl sm:text-2xl font-bold font-mono ${analytics.profitFactor >= 1 ? "text-profit" : "text-loss"}`}>
            {analytics.profitFactor === Infinity ? "∞" : analytics.profitFactor.toFixed(2)}
          </div>
          <div className="mt-2 text-[10px] sm:text-xs text-text-muted">
            Gross P / Gross L
          </div>
        </div>

        {/* Avg Win */}
        <div className="glass-card rounded-xl p-3 sm:p-4">
          <div className="text-[10px] sm:text-xs text-text-muted uppercase tracking-wider mb-2">Avg Win</div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-profit">
            +{formatDollars(analytics.avgWin)}
          </div>
          <div className="mt-2 text-[10px] sm:text-xs text-text-muted truncate">
            Best: +{formatDollars(analytics.largestWin)}
          </div>
        </div>

        {/* Avg Loss */}
        <div className="glass-card rounded-xl p-3 sm:p-4">
          <div className="text-[10px] sm:text-xs text-text-muted uppercase tracking-wider mb-2">Avg Loss</div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-loss">
            -{formatDollars(analytics.avgLoss)}
          </div>
          <div className="mt-2 text-[10px] sm:text-xs text-text-muted truncate">
            Worst: {formatDollars(analytics.largestLoss)}
          </div>
        </div>
      </div>

      {/* Side Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {/* Long Stats */}
        <div className="glass-card rounded-xl p-4 sm:p-5">
          <div className="flex items-center gap-3 mb-3 sm:mb-4">
            <div className="w-8 h-8 sm:w-10 sm:h-10 bg-profit/10 rounded-lg flex items-center justify-center">
              <svg className="w-4 h-4 sm:w-5 sm:h-5 text-profit" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 10l7-7m0 0l7 7m-7-7v18" />
              </svg>
            </div>
            <div>
              <div className="text-white font-semibold text-sm sm:text-base">Long Trades</div>
              <div className="text-text-muted text-xs sm:text-sm">{analytics.longStats.trades} trades</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div>
              <div className="text-[10px] sm:text-xs text-text-muted mb-1">Total PnL</div>
              <div className={`font-mono font-medium text-sm sm:text-base ${analytics.longStats.pnl >= 0 ? "text-profit" : "text-loss"}`}>
                {analytics.longStats.pnl >= 0 ? "+" : ""}{formatDollars(analytics.longStats.pnl)}
              </div>
            </div>
            <div>
              <div className="text-[10px] sm:text-xs text-text-muted mb-1">Win Rate</div>
              <div className={`font-mono font-medium text-sm sm:text-base ${analytics.longStats.winRate >= 50 ? "text-profit" : "text-loss"}`}>
                {analytics.longStats.winRate.toFixed(1)}%
              </div>
            </div>
          </div>
        </div>

        {/* Short Stats */}
        <div className="glass-card rounded-xl p-4 sm:p-5">
          <div className="flex items-center gap-3 mb-3 sm:mb-4">
            <div className="w-8 h-8 sm:w-10 sm:h-10 bg-loss/10 rounded-lg flex items-center justify-center">
              <svg className="w-4 h-4 sm:w-5 sm:h-5 text-loss" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
              </svg>
            </div>
            <div>
              <div className="text-white font-semibold text-sm sm:text-base">Short Trades</div>
              <div className="text-text-muted text-xs sm:text-sm">{analytics.shortStats.trades} trades</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div>
              <div className="text-[10px] sm:text-xs text-text-muted mb-1">Total PnL</div>
              <div className={`font-mono font-medium text-sm sm:text-base ${analytics.shortStats.pnl >= 0 ? "text-profit" : "text-loss"}`}>
                {analytics.shortStats.pnl >= 0 ? "+" : ""}{formatDollars(analytics.shortStats.pnl)}
              </div>
            </div>
            <div>
              <div className="text-[10px] sm:text-xs text-text-muted mb-1">Win Rate</div>
              <div className={`font-mono font-medium text-sm sm:text-base ${analytics.shortStats.winRate >= 50 ? "text-profit" : "text-loss"}`}>
                {analytics.shortStats.winRate.toFixed(1)}%
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Holding Period Stats */}
      <div className="glass-card rounded-xl p-5">
        <h3 className="text-lg font-semibold text-white mb-4">Holding Period</h3>
        <div className="grid grid-cols-3 gap-4">
          <div>
            <div className="text-xs text-text-muted uppercase tracking-wider mb-1">Average</div>
            <div className="text-xl font-bold font-mono text-white">
              {formatHoldingTime(analytics.avgHoldingPeriod)}
            </div>
          </div>
          <div>
            <div className="text-xs text-text-muted uppercase tracking-wider mb-1">Shortest</div>
            <div className="text-xl font-bold font-mono text-text-secondary">
              {formatHoldingTime(analytics.shortestHold)}
            </div>
          </div>
          <div>
            <div className="text-xs text-text-muted uppercase tracking-wider mb-1">Longest</div>
            <div className="text-xl font-bold font-mono text-text-secondary">
              {formatHoldingTime(analytics.longestHold)}
            </div>
          </div>
        </div>
      </div>

      {/* Best/Worst Trades */}
      {(analytics.bestTrade || analytics.worstTrade) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Best Trade */}
          {analytics.bestTrade && (
            <div className="glass-card rounded-xl p-5 border border-profit/20">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-profit/10 rounded-lg flex items-center justify-center">
                  <svg className="w-4 h-4 text-profit" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-profit">Best Trade</span>
              </div>
              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-text-muted text-sm">Market</span>
                  <span className="text-white text-sm font-mono">
                    {analytics.bestTrade.marketId.length > 15
                      ? `${analytics.bestTrade.marketId.slice(0, 15)}...`
                      : analytics.bestTrade.marketId}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted text-sm">Side</span>
                  <span className={`text-sm font-medium ${analytics.bestTrade.side === "long" ? "text-profit" : "text-loss"}`}>
                    {analytics.bestTrade.side.toUpperCase()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted text-sm">PnL</span>
                  <span className="text-profit font-mono font-bold">
                    +{formatDollars(analytics.bestTrade.pnl || 0)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Worst Trade */}
          {analytics.worstTrade && analytics.worstTrade.pnl !== undefined && analytics.worstTrade.pnl < 0 && (
            <div className="glass-card rounded-xl p-5 border border-loss/20">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-loss/10 rounded-lg flex items-center justify-center">
                  <svg className="w-4 h-4 text-loss" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <span className="text-sm font-semibold text-loss">Worst Trade</span>
              </div>
              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-text-muted text-sm">Market</span>
                  <span className="text-white text-sm font-mono">
                    {analytics.worstTrade.marketId.length > 15
                      ? `${analytics.worstTrade.marketId.slice(0, 15)}...`
                      : analytics.worstTrade.marketId}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted text-sm">Side</span>
                  <span className={`text-sm font-medium ${analytics.worstTrade.side === "long" ? "text-profit" : "text-loss"}`}>
                    {analytics.worstTrade.side.toUpperCase()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted text-sm">PnL</span>
                  <span className="text-loss font-mono font-bold">
                    {formatDollars(analytics.worstTrade.pnl || 0)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AnalyticsDashboard;
