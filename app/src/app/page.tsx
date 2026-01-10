"use client";

import { useEffect, useState, useCallback } from "react";
import { MarketCard } from "@/components/markets/MarketCard";
import { Market, useMarketStore } from "@/stores/marketStore";
import { MARKET_CATEGORIES } from "@/lib/constants";
import { fetchKalshiMarkets, mapKalshiMarket } from "@/lib/kalshi";

export default function HomePage() {
  const { markets, setMarkets, setLoading, setError } = useMarketStore();
  const [filter, setFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [loading, setLocalLoading] = useState(true);
  const [totalStats, setTotalStats] = useState({
    volume24h: 0,
    openInterest: 0,
  });

  const loadMarkets = useCallback(async () => {
    setLocalLoading(true);
    setLoading(true);

    try {
      // Fetch markets from Kalshi API
      const response = await fetchKalshiMarkets({ limit: 100 });

      // Map to our format and filter for active markets with activity
      const mappedMarkets = response.markets
        .filter((m) => m.status === "active")
        .map(mapKalshiMarket)
        .filter((m) => m.markPrice > 0) // Only markets with prices
        .sort((a, b) => b.volume24h - a.volume24h); // Sort by volume

      setMarkets(mappedMarkets);

      // Calculate totals
      const totals = mappedMarkets.reduce(
        (acc, m) => ({
          volume24h: acc.volume24h + m.volume24h,
          openInterest: acc.openInterest + m.openInterest,
        }),
        { volume24h: 0, openInterest: 0 }
      );
      setTotalStats(totals);
    } catch (error) {
      console.error("Failed to fetch markets:", error);
      setError("Failed to load markets from Kalshi");
    } finally {
      setLocalLoading(false);
      setLoading(false);
    }
  }, [setMarkets, setLoading, setError]);

  useEffect(() => {
    loadMarkets();

    // Refresh every 30 seconds
    const interval = setInterval(loadMarkets, 30000);
    return () => clearInterval(interval);
  }, [loadMarkets]);

  const filteredMarkets = markets.filter((market) => {
    const matchesCategory = filter === "all" || market.category === filter;
    const matchesSearch =
      search === "" ||
      market.title.toLowerCase().includes(search.toLowerCase()) ||
      market.marketId.toLowerCase().includes(search.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Hero Section */}
      <div className="text-center mb-12">
        <h1 className="text-4xl font-bold mb-4">
          Trade Predictions with{" "}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-blue-500">
            Up to 40x Leverage
          </span>
        </h1>
        <p className="text-gray-400 text-lg max-w-2xl mx-auto">
          Long or short any prediction market outcome. Forced expiry, no funding
          rates, and real Kalshi market integration.
        </p>
      </div>

      {/* Stats Bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4 text-center">
          <div className="text-2xl font-bold text-white">
            ${totalStats.volume24h >= 1000000
              ? `${(totalStats.volume24h / 1000000).toFixed(1)}M`
              : totalStats.volume24h >= 1000
              ? `${(totalStats.volume24h / 1000).toFixed(1)}K`
              : totalStats.volume24h.toLocaleString()}
          </div>
          <div className="text-sm text-gray-400">24h Volume</div>
        </div>
        <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4 text-center">
          <div className="text-2xl font-bold text-white">
            ${totalStats.openInterest >= 1000000
              ? `${(totalStats.openInterest / 1000000).toFixed(1)}M`
              : totalStats.openInterest >= 1000
              ? `${(totalStats.openInterest / 1000).toFixed(1)}K`
              : totalStats.openInterest.toLocaleString()}
          </div>
          <div className="text-sm text-gray-400">Open Interest</div>
        </div>
        <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4 text-center">
          <div className="text-2xl font-bold text-white">{markets.length}</div>
          <div className="text-sm text-gray-400">Active Markets</div>
        </div>
        <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4 text-center">
          <div className="text-2xl font-bold text-white">40x</div>
          <div className="text-sm text-gray-400">Max Leverage</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-4 mb-6">
        {/* Search */}
        <div className="flex-1">
          <input
            type="text"
            placeholder="Search markets..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-gray-800/50 border border-gray-700 rounded-lg px-4 py-3 text-white placeholder-gray-400 focus:border-purple-500 focus:outline-none"
          />
        </div>

        {/* Category Filter */}
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => setFilter("all")}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              filter === "all"
                ? "bg-purple-500 text-white"
                : "bg-gray-800/50 text-gray-400 hover:text-white border border-gray-700"
            }`}
          >
            All
          </button>
          {Object.entries(MARKET_CATEGORIES).map(([key, value]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                filter === key
                  ? `${value.color} text-white`
                  : "bg-gray-800/50 text-gray-400 hover:text-white border border-gray-700"
              }`}
            >
              {value.label}
            </button>
          ))}
        </div>
      </div>

      {/* Markets Grid */}
      {loading ? (
        <div className="text-center py-12">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-500 mx-auto"></div>
          <p className="text-gray-400 mt-4">Loading markets...</p>
        </div>
      ) : filteredMarkets.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-gray-400">No markets found</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredMarkets.map((market) => (
            <MarketCard key={market.publicKey} market={market} />
          ))}
        </div>
      )}
    </div>
  );
}
