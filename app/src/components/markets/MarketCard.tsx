"use client";

import { FC, useMemo } from "react";
import Link from "next/link";
import { Market } from "@/stores/marketStore";
import { formatPrice, MARKET_CATEGORIES } from "@/lib/constants";

interface Props {
  market: Market;
}

const CATEGORY_BADGES: Record<string, string> = {
  FedRates: "badge-fed",
  Election: "badge-election",
  Crypto: "badge-crypto",
  Sports: "badge-sports",
  Economics: "badge-economics",
  Weather: "badge-weather",
  Custom: "badge-custom",
};

export const MarketCard: FC<Props> = ({ market }) => {
  const category =
    MARKET_CATEGORIES[market.category as keyof typeof MARKET_CATEGORIES] ||
    MARKET_CATEGORIES.Custom;

  const timeRemaining = getTimeRemaining(market.expiryTimestamp);
  const priceChange = market.markPrice - 50;
  const isPositive = priceChange >= 0;
  const badgeClass = CATEGORY_BADGES[market.category] || "badge-custom";

  // Generate mini sparkline path
  const sparklinePath = useMemo(() => {
    const points = 12;
    const height = 24;
    const width = 64;
    const baseY = height / 2;

    // Create a semi-random but consistent path based on market ID
    const seed = market.marketId
      .split("")
      .reduce((a, b) => a + b.charCodeAt(0), 0);
    const trend = isPositive ? -1 : 1;

    let path = `M0 ${baseY}`;
    for (let i = 1; i <= points; i++) {
      const x = (i / points) * width;
      const noise = Math.sin(seed + i * 0.7) * 6;
      const trendOffset = (i / points) * 8 * trend;
      const y = baseY + noise + trendOffset;
      path += ` L${x} ${Math.max(2, Math.min(height - 2, y))}`;
    }

    return path;
  }, [market.marketId, isPositive]);

  return (
    <Link href={`/trade/${market.marketId}`} className="block group">
      <div className="trading-card h-full">
        {/* Header Row */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className={`badge ${badgeClass}`}>{category.label}</span>
            <span className="text-[10px] font-medium text-text-muted bg-surface-100 px-1.5 py-0.5 rounded">
              KALSHI
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-text-muted">
            <svg
              className="w-3.5 h-3.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <circle cx="12" cy="12" r="10" strokeWidth="1.5" />
              <path strokeWidth="1.5" d="M12 6v6l4 2" />
            </svg>
            {timeRemaining}
          </div>
        </div>

        {/* Title */}
        <h3 className="text-white font-medium mb-4 line-clamp-2 min-h-[48px] leading-snug group-hover:text-kalshi transition-colors">
          {market.title}
        </h3>

        {/* Price Section */}
        <div className="flex items-end justify-between mb-4">
          <div>
            <div className="price-display text-white">
              {formatPrice(market.markPrice)}
            </div>
            <div
              className={`flex items-center gap-1 text-sm font-medium mt-1 ${
                isPositive ? "text-profit" : "text-loss"
              }`}
            >
              <svg
                className={`w-3.5 h-3.5 ${isPositive ? "" : "rotate-180"}`}
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M5.293 9.707a1 1 0 010-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 01-1.414 1.414L11 7.414V15a1 1 0 11-2 0V7.414L6.707 9.707a1 1 0 01-1.414 0z"
                  clipRule="evenodd"
                />
              </svg>
              {isPositive ? "+" : ""}
              {priceChange}
            </div>
          </div>

          {/* Sparkline Chart */}
          <div className="mini-chart flex items-center justify-center">
            <svg
              className="w-16 h-6"
              viewBox="0 0 64 24"
              preserveAspectRatio="none"
            >
              {/* Gradient fill under line */}
              <defs>
                <linearGradient
                  id={`gradient-${market.marketId}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor={isPositive ? "#00D632" : "#FF3B3B"}
                    stopOpacity="0.3"
                  />
                  <stop
                    offset="100%"
                    stopColor={isPositive ? "#00D632" : "#FF3B3B"}
                    stopOpacity="0"
                  />
                </linearGradient>
              </defs>
              {/* Area fill */}
              <path
                d={`${sparklinePath} L64 24 L0 24 Z`}
                fill={`url(#gradient-${market.marketId})`}
              />
              {/* Line */}
              <path
                d={sparklinePath}
                fill="none"
                stroke={isPositive ? "#00D632" : "#FF3B3B"}
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        {/* Stats Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-border">
          <div className="flex items-center gap-4">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-text-muted">
                Vol
              </span>
              <div className="text-sm font-medium text-white">
                ${formatVolume(market.volume24h / 100)}
              </div>
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-text-muted">
                OI
              </span>
              <div className="text-sm font-medium text-white">
                ${formatVolume(market.openInterest / 100)}
              </div>
            </div>
          </div>

          {/* Trade Button Hint */}
          <div className="opacity-0 group-hover:opacity-100 transition-opacity">
            <span className="text-xs font-medium text-kalshi flex items-center gap-1">
              Trade
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
};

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

function formatVolume(value: number): string {
  if (value >= 1000000) {
    return `${(value / 1000000).toFixed(1)}M`;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}K`;
  }
  return value.toLocaleString();
}

export default MarketCard;
