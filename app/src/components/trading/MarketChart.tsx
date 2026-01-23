"use client";

import { useEffect, useRef, useState } from "react";
import { createChart, ColorType, LineStyle } from "lightweight-charts";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import { usePriceHistory } from "@/hooks/usePriceHistory";

interface MarketChartProps {
  currentPrice: number;
  marketId: string;
}

type Timeframe = "1H" | "4H" | "1D" | "1W";

const TIMEFRAME_CONFIG: Record<Timeframe, { intervalSeconds: number; points: number }> = {
  "1H": { intervalSeconds: 60, points: 60 },      // 1 min candles, 60 points
  "4H": { intervalSeconds: 300, points: 48 },     // 5 min candles, 48 points
  "1D": { intervalSeconds: 300, points: 288 },    // 5 min candles, 288 points
  "1W": { intervalSeconds: 3600, points: 168 },   // 1 hour candles, 168 points
};

export function MarketChart({ currentPrice, marketId }: MarketChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>("1D");
  const [chartType, setChartType] = useState<"line" | "candle">("line");

  const config = TIMEFRAME_CONFIG[timeframe];

  const { lineData, candles, loading, hasRealData } = usePriceHistory({
    marketId,
    currentPrice,
    intervalSeconds: config.intervalSeconds,
    historyPoints: config.points,
  });

  // Initialize chart
  useEffect(() => {
    if (!chartContainerRef.current) return;

    // Prevent duplicate charts
    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
      seriesRef.current = null;
    }

    // Clear any existing chart in the container
    chartContainerRef.current.innerHTML = "";

    let isMounted = true;

    // Dynamically import the series type
    import("lightweight-charts").then(({ LineSeries, CandlestickSeries }) => {
      if (!chartContainerRef.current || !isMounted) return;

      const chart = createChart(chartContainerRef.current, {
        layout: {
          background: { type: ColorType.Solid, color: "transparent" },
          textColor: "#9CA3AF",
        },
        grid: {
          vertLines: { color: "rgba(55, 65, 81, 0.5)" },
          horzLines: { color: "rgba(55, 65, 81, 0.5)" },
        },
        width: chartContainerRef.current.clientWidth,
        height: 300,
        timeScale: {
          timeVisible: true,
          secondsVisible: false,
          borderColor: "#374151",
        },
        rightPriceScale: {
          borderColor: "#374151",
          scaleMargins: {
            top: 0.1,
            bottom: 0.1,
          },
        },
        crosshair: {
          vertLine: {
            color: "#00D26A",
            width: 1,
            style: LineStyle.Dashed,
            labelBackgroundColor: "#00D26A",
          },
          horzLine: {
            color: "#00D26A",
            width: 1,
            style: LineStyle.Dashed,
            labelBackgroundColor: "#00D26A",
          },
        },
      });

      chartRef.current = chart;

      // Create series based on chart type
      if (chartType === "candle" && candles.length > 0) {
        const series = chart.addSeries(CandlestickSeries, {
          upColor: "#00D26A",
          downColor: "#FF4757",
          borderUpColor: "#00D26A",
          borderDownColor: "#FF4757",
          wickUpColor: "#00D26A",
          wickDownColor: "#FF4757",
          priceFormat: {
            type: "custom",
            formatter: (price: number) => `${price.toFixed(1)}¢`,
          },
        });
        series.setData(candles as any);
        seriesRef.current = series as any;
      } else {
        const series = chart.addSeries(LineSeries, {
          color: "#00D26A",
          lineWidth: 2,
          priceFormat: {
            type: "custom",
            formatter: (price: number) => `${price.toFixed(1)}¢`,
          },
        });
        series.setData(lineData as any);
        seriesRef.current = series as any;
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
        seriesRef.current = null;
      }
    };
    // Include data arrays so chart recreates when data first becomes available
  }, [chartType, lineData.length, candles.length]);

  // Update data when timeframe or data changes
  useEffect(() => {
    if (!seriesRef.current || !chartRef.current) return;

    // Small delay to ensure chart is ready after async creation
    const timer = setTimeout(() => {
      if (!seriesRef.current || !chartRef.current) return;

      if (chartType === "candle" && candles.length > 0) {
        seriesRef.current.setData(candles as any);
      } else if (lineData.length > 0) {
        seriesRef.current.setData(lineData as any);
      }

      chartRef.current.timeScale().fitContent();
    }, 50);

    return () => clearTimeout(timer);
  }, [lineData, candles, timeframe, chartType]);

  // Real-time price updates
  useEffect(() => {
    if (!seriesRef.current || currentPrice <= 0) return;

    const now = Math.floor(Date.now() / 1000);

    if (chartType === "line") {
      seriesRef.current.update({
        time: now as any,
        value: currentPrice,
      });
    }
  }, [currentPrice, chartType]);

  const isPositive = currentPrice >= 50;

  return (
    <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-4">
          <h3 className="text-lg font-medium text-white">Price Chart</h3>
          <div className="flex items-center gap-2">
            <span className={`text-2xl font-bold ${isPositive ? "text-green-400" : "text-red-400"}`}>
              {currentPrice}¢
            </span>
            <span className="text-sm text-gray-400">YES</span>
          </div>
          {/* Data source indicator */}
          <div className={`flex items-center gap-1 px-2 py-0.5 rounded text-xs ${
            hasRealData ? "bg-green-500/20 text-green-400" : "bg-yellow-500/20 text-yellow-400"
          }`}>
            <span className={`w-1.5 h-1.5 rounded-full ${hasRealData ? "bg-green-400" : "bg-yellow-400"}`} />
            {hasRealData ? "Live Data" : "Building History"}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Chart type toggle */}
          <div className="flex gap-1 bg-gray-700/50 rounded-lg p-1">
            <button
              onClick={() => setChartType("line")}
              className={`px-2 py-1 text-xs rounded-md transition-colors ${
                chartType === "line"
                  ? "bg-kalshi text-black"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Line
            </button>
            <button
              onClick={() => setChartType("candle")}
              className={`px-2 py-1 text-xs rounded-md transition-colors ${
                chartType === "candle"
                  ? "bg-kalshi text-black"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Candle
            </button>
          </div>

          {/* Timeframe selector */}
          <div className="flex gap-1 bg-gray-700/50 rounded-lg p-1">
            {(["1H", "4H", "1D", "1W"] as const).map((tf) => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`px-3 py-1 text-sm rounded-md transition-colors ${
                  timeframe === tf
                    ? "bg-kalshi text-black"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Chart */}
      {loading ? (
        <div className="w-full h-[300px] flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-kalshi"></div>
        </div>
      ) : (
        <div ref={chartContainerRef} className="w-full h-[300px]" />
      )}

      {/* Legend */}
      <div className="flex items-center justify-between mt-4 text-xs text-gray-500">
        <span>Powered by TradingView</span>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="w-3 h-0.5 bg-kalshi"></div>
            <span>YES Price</span>
          </div>
          <span>|</span>
          <span>50¢ = Neutral</span>
        </div>
      </div>
    </div>
  );
}

export default MarketChart;
