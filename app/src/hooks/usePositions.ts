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
  side: "long" | "short";
  size: number;
  entryPrice: number;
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

      const mappedPositions: OnChainPosition[] = positionAccounts.map((acc: any) => ({
        publicKey: acc.publicKey.toString(),
        owner: acc.account.owner.toString(),
        market: acc.account.market.toString(),
        marketIndex: acc.account.marketIndex || 0,
        side: acc.account.side?.long ? "long" : "short",
        size: acc.account.size?.toNumber() || 0,
        entryPrice: acc.account.entryPrice?.toNumber() || 0,
        leverage: acc.account.leverage || 1,
        collateral: (acc.account.collateral?.toNumber() || 0) / 1_000_000, // Convert from base units
        unrealizedPnl: (acc.account.unrealizedPnl?.toNumber() || 0) / 1_000_000,
        realizedPnl: (acc.account.realizedPnl?.toNumber() || 0) / 1_000_000,
        liquidationPrice: acc.account.liquidationPrice?.toNumber() || 0,
        marginRatio: acc.account.lastMarginRatio?.toNumber() || 0,
        openedAt: acc.account.openedAt?.toNumber() || 0,
        lastUpdatedAt: acc.account.lastUpdatedAt?.toNumber() || 0,
      }));

      setPositions(mappedPositions);
    } catch (err: any) {
      console.error("Failed to fetch positions:", err);
      setError(err.message || "Failed to fetch positions");
    } finally {
      setLoading(false);
    }
  }, [program, publicKey]);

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

        return {
          publicKey: positionPDA.toString(),
          owner: positionAccount.owner.toString(),
          market: positionAccount.market.toString(),
          marketIndex: positionAccount.marketIndex || 0,
          side: positionAccount.side?.long ? "long" : "short",
          size: positionAccount.size?.toNumber() || 0,
          entryPrice: positionAccount.entryPrice?.toNumber() || 0,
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
