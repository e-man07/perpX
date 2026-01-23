import { create } from "zustand";
import { PublicKey } from "@solana/web3.js";

export interface Market {
  publicKey: string;
  marketIndex: number;
  marketId: string;
  title: string;
  category: string;
  status: "active" | "paused" | "expired" | "settled";
  markPrice: number;
  lastPrice: number;
  volume24h: number;
  openInterest: number;
  expiryTimestamp: number;
  isSettled: boolean;
  settlementPrice?: number;
}

export interface Position {
  publicKey: string;
  marketId: string;
  side: "long" | "short";
  size: number;
  entryPrice: number;
  currentPrice?: number; // Real-time price from Kalshi
  leverage: number;
  collateral: number;
  liquidationPrice: number;
  unrealizedPnl: number;
  marginRatio: number;
}

interface MarketStore {
  markets: Market[];
  positions: Position[];
  selectedMarket: Market | null;
  loading: boolean;
  error: string | null;

  // Actions
  setMarkets: (markets: Market[]) => void;
  setPositions: (positions: Position[]) => void;
  selectMarket: (market: Market | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  updateMarketPrice: (marketId: string, price: number) => void;
}

export const useMarketStore = create<MarketStore>((set) => ({
  markets: [],
  positions: [],
  selectedMarket: null,
  loading: false,
  error: null,

  setMarkets: (markets) => set({ markets }),
  setPositions: (positions) => set({ positions }),
  selectMarket: (market) => set({ selectedMarket: market }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),

  updateMarketPrice: (marketId, price) =>
    set((state) => ({
      markets: state.markets.map((m) =>
        m.marketId === marketId ? { ...m, markPrice: price } : m
      ),
    })),
}));

export default useMarketStore;
