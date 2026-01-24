"use client";

import { useState, useEffect, useCallback, useRef } from "react";

export interface Trade {
  id?: number; // Auto-incremented by IndexedDB
visibleId: string; // For display
  marketId: string;
  side: "long" | "short";
  action: "open" | "close";
  size: number;
  price: number;
  pnl?: number; // Only for close trades
  timestamp: number;
  txSignature: string;
  walletAddress: string;
}

const DB_NAME = "PredictionPerpsDB";
const DB_VERSION = 4; // Bumped to handle version mismatch
const STORE_NAME = "trades";

// Initialize IndexedDB
function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // Delete old store if it exists and recreate (handles schema changes)
      if (db.objectStoreNames.contains(STORE_NAME)) {
        db.deleteObjectStore(STORE_NAME);
      }

      // Create trades store with indexes
      const store = db.createObjectStore(STORE_NAME, {
        keyPath: "id",
        autoIncrement: true,
      });

      // Create indexes for querying
      store.createIndex("walletAddress", "walletAddress", { unique: false });
      store.createIndex("timestamp", "timestamp", { unique: false });
      store.createIndex("marketId", "marketId", { unique: false });
      store.createIndex("wallet_timestamp", ["walletAddress", "timestamp"], { unique: false });
    };
  });
}

// Get all trades for a wallet
async function getTradesForWallet(walletAddress: string): Promise<Trade[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const index = store.index("walletAddress");
    const request = index.getAll(walletAddress);

    request.onsuccess = () => {
      // Sort by timestamp descending
      const trades = request.result.sort((a, b) => b.timestamp - a.timestamp);
      resolve(trades);
    };
    request.onerror = () => reject(request.error);
  });
}

// Add a trade
async function addTradeToDb(trade: Omit<Trade, "id">): Promise<Trade> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const request = store.add(trade);

    request.onsuccess = () => {
      resolve({ ...trade, id: request.result as number });
    };
    request.onerror = () => reject(request.error);
  });
}

// Clear all trades for a wallet
async function clearTradesForWallet(walletAddress: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const index = store.index("walletAddress");
    const request = index.openCursor(walletAddress);

    request.onsuccess = (event) => {
      const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function useTradeHistory(walletAddress?: string) {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const dbReady = useRef(false);

  // Load trades from IndexedDB on mount or wallet change
  useEffect(() => {
    if (!walletAddress) {
      setTrades([]);
      setLoading(false);
      return;
    }

    async function loadTrades() {
      if (!walletAddress) return;
      setLoading(true);
      setError(null);

      try {
        const storedTrades = await getTradesForWallet(walletAddress);
        setTrades(storedTrades);
        dbReady.current = true;
      } catch (err: any) {
        console.error("Failed to load trade history:", err);
        setError(err.message || "Failed to load trades");
      } finally {
        setLoading(false);
      }
    }

    loadTrades();
  }, [walletAddress]);

  // Record opening a position
  const recordOpenPosition = useCallback(async (params: {
    marketId: string;
    side: "long" | "short";
    size: number;
    price: number;
    txSignature: string;
  }) => {
    if (!walletAddress) return null;

    try {
      const trade = await addTradeToDb({
        visibleId: `${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        marketId: params.marketId,
        side: params.side,
        action: "open",
        size: params.size,
        price: params.price,
        timestamp: Date.now(),
        txSignature: params.txSignature,
        walletAddress,
      });

      setTrades((prev) => [trade, ...prev]);
      return trade;
    } catch (err) {
      console.error("Failed to record open position:", err);
      return null;
    }
  }, [walletAddress]);

  // Record closing a position
  const recordClosePosition = useCallback(async (params: {
    marketId: string;
    side: "long" | "short";
    size: number;
    price: number;
    pnl: number;
    txSignature: string;
  }) => {
    if (!walletAddress) return null;

    try {
      const trade = await addTradeToDb({
        visibleId: `${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        marketId: params.marketId,
        side: params.side,
        action: "close",
        size: params.size,
        price: params.price,
        pnl: params.pnl,
        timestamp: Date.now(),
        txSignature: params.txSignature,
        walletAddress,
      });

      setTrades((prev) => [trade, ...prev]);
      return trade;
    } catch (err) {
      console.error("Failed to record close position:", err);
      return null;
    }
  }, [walletAddress]);

  // Clear all trades for this wallet
  const clearHistory = useCallback(async () => {
    if (!walletAddress) return;

    try {
      await clearTradesForWallet(walletAddress);
      setTrades([]);
    } catch (err) {
      console.error("Failed to clear trade history:", err);
    }
  }, [walletAddress]);

  return {
    trades,
    loading,
    error,
    recordOpenPosition,
    recordClosePosition,
    clearHistory,
  };
}

export default useTradeHistory;
