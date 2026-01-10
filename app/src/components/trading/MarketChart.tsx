"use client";

import { useEffect, useRef, useState } from "react";
import { createChart, ColorType, LineStyle } from "lightweight-charts";
import type { IChartApi, ISeriesApi } from "lightweight-charts";

interface MarketChartProps {
  currentPrice: number;
  marketId: string;
}

// Generate mock historical data for demo
function generateMockHistory(currentPrice: number, points: number = 100): { time: number; value: number }[] {
  const data: { time: number; value: number }[] = [];
  const now = Math.floor(Date.now() / 1000);
  const interval = 300; // 5 minute intervals

  let price = currentPrice - 10 + Math.random() * 5; // Start somewhere below current

  for (let i = points; i >= 0; i--) {
    const time = now - i * interval;
    // Random walk towards current price
    const drift = (currentPrice - price) * 0.02;
    const noise = (Math.random() - 0.5) * 3;
    price = Math.max(1, Math.min(99, price + drift + noise));

    data.push({
      time,
      value: Math.round(price * 100) / 100,
    });
  }

  // Ensure last point is current price
  if (data.length > 0) {
    data[data.length - 1].value = currentPrice;
  }

  return data;
}

export function MarketChart({ currentPrice, marketId }: MarketChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const [timeframe, setTimeframe] = useState<"1H" | "4H" | "1D" | "1W">("1D");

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
    import("lightweight-charts").then(({ LineSeries }) => {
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
            color: "#8B5CF6",
            width: 1,
            style: LineStyle.Dashed,
            labelBackgroundColor: "#8B5CF6",
          },
          horzLine: {
            color: "#8B5CF6",
            width: 1,
            style: LineStyle.Dashed,
            labelBackgroundColor: "#8B5CF6",
          },
        },
      });

      // Create line series
      const series = chart.addSeries(LineSeries, {
        color: "#8B5CF6",
        lineWidth: 2,
        priceFormat: {
          type: "custom",
          formatter: (price: number) => `${price.toFixed(1)}¢`,
        },
      });

      chartRef.current = chart;
      seriesRef.current = series as any;

      // Set initial data
      if (currentPrice > 0) {
        const pointsMap = {
          "1H": 12,
          "4H": 48,
          "1D": 288,
          "1W": 168,
        };
        const data = generateMockHistory(currentPrice, pointsMap[timeframe]);
        series.setData(data as any);
        chart.timeScale().fitContent();
      }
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
  }, []);

  // Update data when timeframe changes
  useEffect(() => {
    if (!seriesRef.current || !chartRef.current || currentPrice <= 0) return;

    const pointsMap = {
      "1H": 12,
      "4H": 48,
      "1D": 288,
      "1W": 168,
    };

    const data = generateMockHistory(currentPrice, pointsMap[timeframe]);
    seriesRef.current.setData(data as any);
    chartRef.current.timeScale().fitContent();
  }, [timeframe, marketId]);

  // Real-time price updates
  useEffect(() => {
    if (!seriesRef.current || currentPrice <= 0) return;

    const now = Math.floor(Date.now() / 1000);
    seriesRef.current.update({
      time: now as any,
      value: currentPrice,
    });
  }, [currentPrice]);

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
        </div>

        {/* Timeframe selector */}
        <div className="flex gap-1 bg-gray-700/50 rounded-lg p-1">
          {(["1H", "4H", "1D", "1W"] as const).map((tf) => (
            <button
              key={tf}
              onClick={() => setTimeframe(tf)}
              className={`px-3 py-1 text-sm rounded-md transition-colors ${
                timeframe === tf
                  ? "bg-purple-500 text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
      </div>

      {/* Chart */}
      <div ref={chartContainerRef} className="w-full" />

      {/* Legend */}
      <div className="flex items-center justify-between mt-4 text-xs text-gray-500">
        <span>Powered by TradingView</span>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="w-3 h-0.5 bg-purple-500"></div>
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
