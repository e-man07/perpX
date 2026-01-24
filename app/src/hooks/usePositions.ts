"use client";

import { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useProgram } from "./useProgram";
import { PROGRAM_ID, getGlobalConfigPDA } from "@/lib/anchor/constants";

export interface OnChainPosition {
  publicKey: string;
  owner: string;
  market: string;
  marketIndex: number;
  marketId: string; // Kalshi ticker
  side: "long" | "short";
  size: number;
  entryPrice: number;
  currentPrice: number; // Live price from Kalshi
  leverage: number;
  collateral: number;
  unrealizedPnl: number;
  realizedPnl: number;
  liquidationPrice: number;
  marginRatio: number;
  openedAt: number;
  lastUpdatedAt: number;
}

export interface OnChainMarket {
  publicKey: string;
  marketIndex: number;
  marketId: string;
  title: string;
  category: string;
  status: string;
  markPrice: number;
  lastPrice: number;
  openInterest: number;
  expiryTimestamp: number;
}

export function usePositions() {
  const { program, publicKey, connected } = useProgram();
  const [positions, setPositions] = useState<OnChainPosition[]>([]);
  const [markets, setMarkets] = useState<OnChainMarket[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch current price for a market from Kalshi
  const fetchCurrentPrice = useCallback(async (marketId: string): Promise<number> => {
    try {
      const response = await fetch(`/api/markets/${encodeURIComponent(marketId)}`);
      if (!response.ok) return 50; // Default to 50 if not found
      const data = await response.json();
      const market = data.market;
      // Use mid-price or last price
      if (market.yes_bid && market.yes_ask) {
        return Math.round((market.yes_bid + market.yes_ask) / 2);
      }
      return market.last_price || 50;
    } catch {
      return 50;
    }
  }, []);

  // Fetch all positions for the connected user
  const fetchPositions = useCallback(async () => {
    if (!program || !publicKey) {
      setPositions([]);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Fetch all Position accounts owned by user
      const positionAccounts = await (program.account as any).position.all([
        {
          memcmp: {
            offset: 8, // After discriminator
            bytes: publicKey.toBase58(),
          },
        },
      ]);

      // Also fetch markets to get market IDs (Kalshi tickers)
      const marketAccounts = await (program.account as any).market.all();
      const marketMap = new Map<string, { marketId: string; markPrice: number; marketIndex: number }>();
      for (const acc of marketAccounts) {
        // Handle marketId which is stored as a fixed byte array on-chain
        let marketId = "";
        if (acc.account.marketId) {
          if (typeof acc.account.marketId === "string") {
            marketId = acc.account.marketId;
          } else if (Array.isArray(acc.account.marketId) || acc.account.marketId instanceof Uint8Array) {
            // Decode byte array to UTF-8 string, removing null bytes
            const bytes = new Uint8Array(acc.account.marketId);
            marketId = new TextDecoder().decode(bytes).replace(/\0/g, "").trim();
          } else if (acc.account.marketId.toString) {
            // Fallback: try toString and clean up
            const raw = acc.account.marketId.toString();
            // Check if it's comma-separated byte values
            if (/^\d+(,\d+)*$/.test(raw)) {
              const bytes = new Uint8Array(raw.split(",").map(Number));
              marketId = new TextDecoder().decode(bytes).replace(/\0/g, "").trim();
            } else {
              marketId = raw.replace(/\0/g, "").trim();
            }
          }
        }

        // Get market index from the market account
        const marketIndex = acc.account.marketIndex?.toNumber?.() ?? acc.account.marketIndex ?? 0;

        marketMap.set(acc.publicKey.toString(), {
          marketId,
          markPrice: acc.account.markPrice?.toNumber() || 50,
          marketIndex,
        });
      }

      // Map positions with market info
      const mappedPositions: OnChainPosition[] = await Promise.all(
        positionAccounts.map(async (acc: any) => {
          const marketPubkey = acc.account.market.toString();
          const marketInfo = marketMap.get(marketPubkey);
          const marketId = marketInfo?.marketId || "";
          // Get market index from market map (derived from market account, not position)
          const marketIndex = marketInfo?.marketIndex ?? 0;

          // Fetch current price from Kalshi if we have a market ID
          let currentPrice = marketInfo?.markPrice || acc.account.entryPrice?.toNumber() || 50;
          if (marketId) {
            currentPrice = await fetchCurrentPrice(marketId);
          }

          return {
            publicKey: acc.publicKey.toString(),
            owner: acc.account.owner.toString(),
            market: marketPubkey,
            marketIndex,
            marketId,
            side: acc.account.side?.long ? "long" : "short",
            size: acc.account.size?.toNumber() || 0,
            entryPrice: acc.account.entryPrice?.toNumber() || 0,
            currentPrice,
            leverage: acc.account.leverage || 1,
            collateral: (acc.account.collateral?.toNumber() || 0) / 1_000_000, // Convert from base units
            unrealizedPnl: (acc.account.unrealizedPnl?.toNumber() || 0) / 1_000_000,
            realizedPnl: (acc.account.realizedPnl?.toNumber() || 0) / 1_000_000,
            liquidationPrice: acc.account.liquidationPrice?.toNumber() || 0,
            marginRatio: acc.account.lastMarginRatio?.toNumber() || 0,
            openedAt: acc.account.openedAt?.toNumber() || 0,
            lastUpdatedAt: acc.account.lastUpdatedAt?.toNumber() || 0,
          };
        })
      );

      // Debug logging
      console.log("Fetched positions:", mappedPositions.map(p => ({
        publicKey: p.publicKey,
        marketIndex: p.marketIndex,
        marketId: p.marketId,
        market: p.market,
        size: p.size,
      })));

      setPositions(mappedPositions);
    } catch (err: any) {
      console.error("Failed to fetch positions:", err);
      setError(err.message || "Failed to fetch positions");
    } finally {
      setLoading(false);
    }
  }, [program, publicKey, fetchCurrentPrice]);

  // Fetch all markets
  const fetchMarkets = useCallback(async () => {
    if (!program) {
      setMarkets([]);
      return;
    }

    try {
      const marketAccounts = await (program.account as any).market.all();

      const mappedMarkets: OnChainMarket[] = marketAccounts.map((acc: any) => ({
        publicKey: acc.publicKey.toString(),
        marketIndex: acc.account.marketIndex || 0,
        marketId: acc.account.marketId || "",
        title: acc.account.title || "",
        category: parseCategory(acc.account.category),
        status: parseStatus(acc.account.status),
        markPrice: acc.account.markPrice?.toNumber() || 50,
        lastPrice: acc.account.lastPrice?.toNumber() || 50,
        openInterest: acc.account.openInterest?.toNumber() || 0,
        expiryTimestamp: acc.account.expiryTimestamp?.toNumber() || 0,
      }));

      setMarkets(mappedMarkets);
    } catch (err: any) {
      console.error("Failed to fetch markets:", err);
    }
  }, [program]);

  // Fetch a single position by market
  const getPositionForMarket = useCallback(
    async (marketPubkey: PublicKey): Promise<OnChainPosition | null> => {
      if (!program || !publicKey) return null;

      try {
        const [positionPDA] = PublicKey.findProgramAddressSync(
          [Buffer.from("position"), marketPubkey.toBuffer(), publicKey.toBuffer()],
          PROGRAM_ID
        );

        const positionAccount = await (program.account as any).position.fetchNullable(positionPDA);

        if (!positionAccount) return null;

        const entryPrice = positionAccount.entryPrice?.toNumber() || 0;
        return {
          publicKey: positionPDA.toString(),
          owner: positionAccount.owner.toString(),
          market: positionAccount.market.toString(),
          marketIndex: positionAccount.marketIndex || 0,
          marketId: "", // Not available in single fetch
          side: positionAccount.side?.long ? "long" : "short",
          size: positionAccount.size?.toNumber() || 0,
          entryPrice,
          currentPrice: entryPrice, // Use entry price as fallback
          leverage: positionAccount.leverage || 1,
          collateral: (positionAccount.collateral?.toNumber() || 0) / 1_000_000,
          unrealizedPnl: (positionAccount.unrealizedPnl?.toNumber() || 0) / 1_000_000,
          realizedPnl: (positionAccount.realizedPnl?.toNumber() || 0) / 1_000_000,
          liquidationPrice: positionAccount.liquidationPrice?.toNumber() || 0,
          marginRatio: positionAccount.lastMarginRatio?.toNumber() || 0,
          openedAt: positionAccount.openedAt?.toNumber() || 0,
          lastUpdatedAt: positionAccount.lastUpdatedAt?.toNumber() || 0,
        };
      } catch (err) {
        console.error("Failed to fetch position:", err);
        return null;
      }
    },
    [program, publicKey]
  );

  // Auto-fetch positions when wallet connects
  useEffect(() => {
    if (connected && publicKey) {
      fetchPositions();
      fetchMarkets();
    } else {
      setPositions([]);
    }
  }, [connected, publicKey, fetchPositions, fetchMarkets]);

  // Refresh positions periodically
  useEffect(() => {
    if (!connected) return;

    const interval = setInterval(() => {
      fetchPositions();
    }, 15000); // Every 15 seconds

    return () => clearInterval(interval);
  }, [connected, fetchPositions]);

  return {
    positions,
    markets,
    loading,
    error,
    fetchPositions,
    fetchMarkets,
    getPositionForMarket,
    connected,
  };
}

// Helper functions to parse enums
function parseCategory(category: any): string {
  if (category?.fedRates) return "FedRates";
  if (category?.election) return "Election";
  if (category?.crypto) return "Crypto";
  if (category?.sports) return "Sports";
  if (category?.economics) return "Economics";
  if (category?.weather) return "Weather";
  return "Custom";
}

function parseStatus(status: any): string {
  if (status?.initializing) return "initializing";
  if (status?.active) return "active";
  if (status?.paused) return "paused";
  if (status?.expired) return "expired";
  if (status?.settling) return "settling";
  if (status?.settled) return "settled";
  return "unknown";
}

export default usePositions;
