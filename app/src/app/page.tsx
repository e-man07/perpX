"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { MarketCard } from "@/components/markets/MarketCard";
import { Market, useMarketStore } from "@/stores/marketStore";
import { MARKET_CATEGORIES, MARKET_REGISTRY } from "@/lib/constants";
import { fetchKalshiMarket, mapKalshiMarket } from "@/lib/kalshi";

const CATEGORY_FILTERS = [
  { key: "all", label: "All Markets" },
  { key: "FedRates", label: "Fed Rates" },
  { key: "Election", label: "Elections" },
  { key: "Crypto", label: "Crypto" },
  { key: "Sports", label: "Sports" },
  { key: "Economics", label: "Economics" },
  { key: "Weather", label: "Weather" },
];

const MARKETS_PER_PAGE = 12;
const TRENDING_COUNT = 6;

export default function HomePage() {
  const { markets, setMarkets, setLoading, setError } = useMarketStore();
  const [filter, setFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [loading, setLocalLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalStats, setTotalStats] = useState({
    volume24h: 0,
    openInterest: 0,
  });

  const loadMarkets = useCallback(async () => {
    setLocalLoading(true);
    setLoading(true);

    try {
      // Get all tickers from the on-chain registry (these are actually tradeable)
      const registryTickers = Object.keys(MARKET_REGISTRY);

      // Fetch live data from Kalshi for each registered market
      // Process in batches to avoid overwhelming the API
      const batchSize = 20;
      const allMarkets: Market[] = [];

      for (let i = 0; i < registryTickers.length; i += batchSize) {
        const batch = registryTickers.slice(i, i + batchSize);
        const batchPromises = batch.map(async (ticker) => {
          try {
            const kalshiMarket = await fetchKalshiMarket(ticker);
            if (kalshiMarket && kalshiMarket.status === "active") {
              return mapKalshiMarket(kalshiMarket);
            }
            return null;
          } catch {
            // Market might not exist on Kalshi anymore, skip it
            return null;
          }
        });

        const batchResults = await Promise.all(batchPromises);
        allMarkets.push(...batchResults.filter((m): m is Market => m !== null && m.markPrice > 0));
      }

      // Sort by volume
      const sortedMarkets = allMarkets.sort((a, b) => b.volume24h - a.volume24h);
      setMarkets(sortedMarkets);

      const totals = sortedMarkets.reduce(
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
    // Refresh every 60 seconds (longer interval since we're fetching many markets)
    const interval = setInterval(loadMarkets, 60000);
    return () => clearInterval(interval);
  }, [loadMarkets]);

  // Filter markets based on search and category
  const filteredMarkets = useMemo(() => {
    return markets.filter((market) => {
      const matchesCategory = filter === "all" || market.category === filter;
      const matchesSearch =
        search === "" ||
        market.title.toLowerCase().includes(search.toLowerCase()) ||
        market.marketId.toLowerCase().includes(search.toLowerCase());
      return matchesCategory && matchesSearch;
    });
  }, [markets, filter, search]);

  // Trending markets (top by volume) - only show when not filtering/searching
  const trendingMarkets = useMemo(() => {
    if (filter !== "all" || search !== "") return [];
    return markets.slice(0, TRENDING_COUNT);
  }, [markets, filter, search]);

  // Remaining markets for pagination (exclude trending when showing all)
  const remainingMarkets = useMemo(() => {
    if (filter !== "all" || search !== "") return filteredMarkets;
    return filteredMarkets.slice(TRENDING_COUNT);
  }, [filteredMarkets, filter, search]);

  // Pagination
  const totalPages = Math.ceil(remainingMarkets.length / MARKETS_PER_PAGE);
  const paginatedMarkets = useMemo(() => {
    const start = (currentPage - 1) * MARKETS_PER_PAGE;
    return remainingMarkets.slice(start, start + MARKETS_PER_PAGE);
  }, [remainingMarkets, currentPage]);

  // Reset to page 1 when filter/search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [filter, search]);

  const formatStatValue = (value: number): string => {
    if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`;
    if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
    return value.toLocaleString();
  };

  return (
    <div className="relative min-h-screen">
      {/* Grid overlay for ambiance */}
      <div className="grid-overlay" />

      {/* Hero Section */}
      <section className="relative pt-8 sm:pt-16 pb-8 sm:pb-12 overflow-hidden">
        {/* Ambient glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[400px] sm:w-[800px] h-[200px] sm:h-[400px] bg-kalshi/5 blur-[80px] sm:blur-[120px] rounded-full pointer-events-none" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-8 sm:mb-12">
            {/* Kalshi Badge */}
            <div className="inline-flex items-center gap-3 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full bg-surface-50 border border-border mb-4 sm:mb-6">
              <div className="flex items-center gap-2">
                <span className="status-dot status-active" />
                <span className="text-xs sm:text-sm text-text-secondary">
                  Live on Solana Devnet
                </span>
              </div>
              <span className="w-px h-4 bg-border" />
              <span className="text-xs sm:text-sm font-medium text-kalshi">
                Powered by Kalshi
              </span>
            </div>

            <h1 className="text-3xl sm:text-5xl md:text-6xl font-bold mb-4 sm:mb-6 leading-tight px-2">
              The{" "}
              <span className="gradient-text-green">Secondary Market</span>
              {" "}for Kalshi
            </h1>

            <p className="text-base sm:text-xl text-text-secondary max-w-2xl mx-auto leading-relaxed px-2">
              Trade Kalshi prediction markets with up to 40x leverage on Solana.
              Go long or short on any outcome, permissionless and non-custodial.
            </p>

            {/* Kalshi Features */}
            <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 mt-6 text-sm text-text-muted">
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 text-kalshi" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span>Real Kalshi Prices</span>
              </div>
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 text-kalshi" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span>Up to 40x Leverage</span>
              </div>
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 text-kalshi" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span>No Funding Rates</span>
              </div>
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 text-kalshi" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span>Permissionless</span>
              </div>
            </div>
          </div>

          {/* Stats Bar */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 max-w-4xl mx-auto">
            <div className="stat-card text-center p-3 sm:p-4">
              <div className="text-xl sm:text-3xl font-bold text-white font-mono mb-1">
                ${formatStatValue(totalStats.volume24h)}
              </div>
              <div className="text-xs sm:text-sm text-text-muted">Kalshi 24h Volume</div>
            </div>
            <div className="stat-card text-center p-3 sm:p-4">
              <div className="text-xl sm:text-3xl font-bold text-white font-mono mb-1">
                ${formatStatValue(totalStats.openInterest)}
              </div>
              <div className="text-xs sm:text-sm text-text-muted">Kalshi Open Interest</div>
            </div>
            <div className="stat-card text-center p-3 sm:p-4">
              <div className="text-xl sm:text-3xl font-bold text-white font-mono mb-1">
                {Object.keys(MARKET_REGISTRY).length}
              </div>
              <div className="text-xs sm:text-sm text-text-muted">Tradeable Markets</div>
            </div>
            <div className="stat-card text-center p-3 sm:p-4">
              <div className="text-xl sm:text-3xl font-bold text-kalshi font-mono mb-1">
                40x
              </div>
              <div className="text-xs sm:text-sm text-text-muted">Max Leverage</div>
            </div>
          </div>
        </div>
      </section>

      {/* Markets Section */}
      <section className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-20">
        {/* Search and Filters */}
        <div className="flex flex-col lg:flex-row gap-4 mb-8">
          {/* Search */}
          <div className="flex-1 relative">
            <svg
              className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              type="text"
              placeholder="Search markets..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input-dark pl-12"
            />
          </div>

          {/* Category Filters */}
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2 lg:pb-0">
            {CATEGORY_FILTERS.map((cat) => (
              <button
                key={cat.key}
                onClick={() => setFilter(cat.key)}
                className={`px-4 py-2.5 rounded-lg font-medium text-sm whitespace-nowrap transition-all
                          ${
                            filter === cat.key
                              ? "bg-kalshi text-black"
                              : "bg-surface-50 text-text-secondary hover:text-white border border-border hover:border-border-hover"
                          }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Loading State */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20">
            <div className="relative w-16 h-16">
              <div className="absolute inset-0 rounded-full border-2 border-kalshi/20" />
              <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-kalshi animate-spin" />
            </div>
            <p className="text-text-muted mt-4">Loading markets...</p>
          </div>
        ) : filteredMarkets.length === 0 ? (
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
                  d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </div>
            <h3 className="text-lg font-semibold text-white mb-2">
              No markets found
            </h3>
            <p className="text-text-muted">
              Try adjusting your search or filter criteria
            </p>
          </div>
        ) : (
          <>
            {/* Trending Markets Section */}
            {trendingMarkets.length > 0 && (
              <div className="mb-10">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-kalshi to-kalshi/50 flex items-center justify-center">
                    <svg className="w-4 h-4 text-black" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                    </svg>
                  </div>
                  <h2 className="text-xl font-bold text-white">Trending Markets</h2>
                  <span className="text-xs text-text-muted bg-surface-50 px-2 py-1 rounded">By Volume</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {trendingMarkets.map((market, index) => (
                    <div
                      key={market.publicKey}
                      className="animate-fade-in relative"
                      style={{ animationDelay: `${index * 50}ms` }}
                    >
                      {index < 3 && (
                        <div className="absolute -top-2 -left-2 z-10 w-6 h-6 rounded-full bg-kalshi flex items-center justify-center text-black text-xs font-bold">
                          {index + 1}
                        </div>
                      )}
                      <MarketCard market={market} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* All Markets Section */}
            {remainingMarkets.length > 0 && (
              <div>
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-8 h-8 rounded-lg bg-surface-50 flex items-center justify-center">
                    <svg className="w-4 h-4 text-text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                    </svg>
                  </div>
                  <h2 className="text-xl font-bold text-white">
                    {filter === "all" && search === "" ? "All Markets" : "Filtered Markets"}
                  </h2>
                  <span className="text-xs text-text-muted bg-surface-50 px-2 py-1 rounded">
                    {remainingMarkets.length} markets
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {paginatedMarkets.map((market, index) => (
                    <div
                      key={market.publicKey}
                      className="animate-fade-in"
                      style={{ animationDelay: `${index * 30}ms` }}
                    >
                      <MarketCard market={market} />
                    </div>
                  ))}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-center gap-2 mt-8">
                    <button
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="px-4 py-2 rounded-lg bg-surface-50 border border-border text-text-secondary
                               hover:text-white hover:border-border-hover disabled:opacity-50 disabled:cursor-not-allowed
                               transition-all"
                    >
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                      </svg>
                    </button>

                    <div className="flex items-center gap-1">
                      {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                        let pageNum: number;
                        if (totalPages <= 5) {
                          pageNum = i + 1;
                        } else if (currentPage <= 3) {
                          pageNum = i + 1;
                        } else if (currentPage >= totalPages - 2) {
                          pageNum = totalPages - 4 + i;
                        } else {
                          pageNum = currentPage - 2 + i;
                        }
                        return (
                          <button
                            key={pageNum}
                            onClick={() => setCurrentPage(pageNum)}
                            className={`w-10 h-10 rounded-lg font-medium transition-all
                                      ${currentPage === pageNum
                                        ? "bg-kalshi text-black"
                                        : "bg-surface-50 border border-border text-text-secondary hover:text-white hover:border-border-hover"
                                      }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="px-4 py-2 rounded-lg bg-surface-50 border border-border text-text-secondary
                               hover:text-white hover:border-border-hover disabled:opacity-50 disabled:cursor-not-allowed
                               transition-all"
                    >
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Bottom Stats */}
        {!loading && filteredMarkets.length > 0 && (
          <div className="text-center mt-12">
            <p className="text-text-muted text-sm">
              Showing {filter === "all" && search === ""
                ? `${trendingMarkets.length + paginatedMarkets.length} of ${markets.length}`
                : `${paginatedMarkets.length} of ${filteredMarkets.length}`} markets
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
