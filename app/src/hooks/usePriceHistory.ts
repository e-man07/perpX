"use client";

import { useState, useEffect, useCallback, useRef } from "react";

export interface PricePoint {
  timestamp: number; // Unix seconds
  price: number;
  marketId: string;
}

export interface CandleData {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

const DB_NAME = "PredictionPerpsDB";
const DB_VERSION = 2; // Bump version to add new store
const STORE_NAME = "priceHistory";

// Initialize IndexedDB with price history store
function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // Create price history store
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {
          keyPath: ["marketId", "timestamp"],
        });

        store.createIndex("marketId", "marketId", { unique: false });
        store.createIndex("timestamp", "timestamp", { unique: false });
        store.createIndex("market_time", ["marketId", "timestamp"], { unique: true });
      }

      // Keep existing trades store if upgrading
      if (!db.objectStoreNames.contains("trades")) {
        const tradesStore = db.createObjectStore("trades", {
          keyPath: "id",
          autoIncrement: true,
        });
        tradesStore.createIndex("walletAddress", "walletAddress", { unique: false });
        tradesStore.createIndex("timestamp", "timestamp", { unique: false });
        tradesStore.createIndex("marketId", "marketId", { unique: false });
        tradesStore.createIndex("wallet_timestamp", ["walletAddress", "timestamp"], { unique: false });
      }
    };
  });
}

// Add a price point to history
async function addPricePoint(point: PricePoint): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);

    // Use put instead of add to avoid duplicate key errors
    const request = store.put(point);

    request.onsuccess = () => resolve();
    request.onerror = () => {
      // Ignore duplicate key errors
      if (request.error?.name === "ConstraintError") {
        resolve();
      } else {
        reject(request.error);
      }
    };
  });
}

// Get price history for a market within a time range
async function getPriceHistory(
  marketId: string,
  startTime: number,
  endTime: number
): Promise<PricePoint[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const index = store.index("market_time");

    const range = IDBKeyRange.bound(
      [marketId, startTime],
      [marketId, endTime]
    );

    const request = index.getAll(range);

    request.onsuccess = () => {
      resolve(request.result.sort((a, b) => a.timestamp - b.timestamp));
    };
    request.onerror = () => reject(request.error);
  });
}

// Convert price points to candle data for a given interval
function aggregateToCandles(
  points: PricePoint[],
  intervalSeconds: number
): CandleData[] {
  if (points.length === 0) return [];

  const candles: Map<number, CandleData> = new Map();

  for (const point of points) {
    // Round down to interval boundary
    const candleTime = Math.floor(point.timestamp / intervalSeconds) * intervalSeconds;

    const existing = candles.get(candleTime);
    if (existing) {
      existing.high = Math.max(existing.high, point.price);
      existing.low = Math.min(existing.low, point.price);
      existing.close = point.price;
    } else {
      candles.set(candleTime, {
        time: candleTime,
        open: point.price,
        high: point.price,
        low: point.price,
        close: point.price,
      });
    }
  }

  return Array.from(candles.values()).sort((a, b) => a.time - b.time);
}

// Generate synthetic history for markets with no data
function generateSyntheticHistory(
  currentPrice: number,
  marketId: string,
  points: number,
  intervalSeconds: number
): PricePoint[] {
  const data: PricePoint[] = [];
  const now = Math.floor(Date.now() / 1000);

  // Use market ID to seed the random walk consistently
  let seed = 0;
  for (let i = 0; i < marketId.length; i++) {
    seed = ((seed << 5) - seed) + marketId.charCodeAt(i);
    seed = seed & seed;
  }

  const seededRandom = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  let price = currentPrice - 5 + seededRandom() * 10;

  for (let i = points; i >= 0; i--) {
    const timestamp = now - i * intervalSeconds;

    // Random walk with drift towards current price
    const drift = (currentPrice - price) * 0.01;
    const noise = (seededRandom() - 0.5) * 2;
    price = Math.max(1, Math.min(99, price + drift + noise));

    data.push({
      timestamp,
      price: Math.round(price * 100) / 100,
      marketId,
    });
  }

  // Ensure last point is current price
  if (data.length > 0) {
    data[data.length - 1].price = currentPrice;
  }

  return data;
}

// Clean up old price data (keep last 7 days)
async function cleanupOldData(marketId: string): Promise<void> {
  const db = await openDB();
  const sevenDaysAgo = Math.floor(Date.now() / 1000) - 7 * 24 * 60 * 60;

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const index = store.index("market_time");

    const range = IDBKeyRange.bound(
      [marketId, 0],
      [marketId, sevenDaysAgo]
    );

    const request = index.openCursor(range);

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

export interface UsePriceHistoryOptions {
  marketId: string;
  currentPrice: number;
  intervalSeconds?: number;
  historyPoints?: number;
}

export function usePriceHistory({
  marketId,
  currentPrice,
  intervalSeconds = 300, // 5 minutes default
  historyPoints = 288, // 24 hours at 5 min intervals
}: UsePriceHistoryOptions) {
  const [candles, setCandles] = useState<CandleData[]>([]);
  const [lineData, setLineData] = useState<{ time: number; value: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasRealData, setHasRealData] = useState(false);
  const lastRecordedPrice = useRef<number | null>(null);
  const lastRecordedTime = useRef<number>(0);

  // Record current price to history (throttled)
  const recordPrice = useCallback(async () => {
    if (!marketId || currentPrice <= 0) return;

    const now = Math.floor(Date.now() / 1000);
    const minInterval = 60; // Only record once per minute

    // Skip if price hasn't changed and we recorded recently
    if (
      lastRecordedPrice.current === currentPrice &&
      now - lastRecordedTime.current < minInterval
    ) {
      return;
    }

    try {
      await addPricePoint({
        timestamp: now,
        price: currentPrice,
        marketId,
      });

      lastRecordedPrice.current = currentPrice;
      lastRecordedTime.current = now;
    } catch (err) {
      console.error("Failed to record price:", err);
    }
  }, [marketId, currentPrice]);

  // Load price history
  const loadHistory = useCallback(async () => {
    if (!marketId || currentPrice <= 0) return;

    setLoading(true);

    try {
      const now = Math.floor(Date.now() / 1000);
      const startTime = now - historyPoints * intervalSeconds;

      // Try to get real history
      const realHistory = await getPriceHistory(marketId, startTime, now);

      if (realHistory.length >= 10) {
        // We have enough real data
        setHasRealData(true);
        const realCandles = aggregateToCandles(realHistory, intervalSeconds);
        setCandles(realCandles);
        setLineData(realHistory.map((p) => ({ time: p.timestamp, value: p.price })));
      } else {
        // Not enough real data, use synthetic with any real points we have
        setHasRealData(false);
        const synthetic = generateSyntheticHistory(
          currentPrice,
          marketId,
          historyPoints,
          intervalSeconds
        );

        // Merge real data into synthetic
        const merged = [...synthetic];
        for (const real of realHistory) {
          const idx = merged.findIndex(
            (p) => Math.abs(p.timestamp - real.timestamp) < intervalSeconds
          );
          if (idx >= 0) {
            merged[idx] = real;
          }
        }

        const syntheticCandles = aggregateToCandles(merged, intervalSeconds);
        setCandles(syntheticCandles);
        setLineData(merged.map((p) => ({ time: p.timestamp, value: p.price })));
      }

      // Clean up old data periodically
      if (Math.random() < 0.1) {
        cleanupOldData(marketId).catch(console.error);
      }
    } catch (err) {
      console.error("Failed to load price history:", err);
      // Fall back to synthetic
      const synthetic = generateSyntheticHistory(
        currentPrice,
        marketId,
        historyPoints,
        intervalSeconds
      );
      const syntheticCandles = aggregateToCandles(synthetic, intervalSeconds);
      setCandles(syntheticCandles);
      setLineData(synthetic.map((p) => ({ time: p.timestamp, value: p.price })));
    } finally {
      setLoading(false);
    }
  }, [marketId, currentPrice, intervalSeconds, historyPoints]);

  // Record price on mount and when it changes
  useEffect(() => {
    recordPrice();
  }, [recordPrice]);

  // Load history on mount
  useEffect(() => {
    loadHistory();
  }, [marketId]); // Only reload when market changes, not price

  // Update latest candle/line point when price changes
  useEffect(() => {
    if (currentPrice <= 0) return;

    const now = Math.floor(Date.now() / 1000);

    // Update line data with new point
    setLineData((prev) => {
      if (prev.length === 0) return prev;
      const updated = [...prev];
      // Update or add the latest point
      if (updated[updated.length - 1].time === now) {
        updated[updated.length - 1].value = currentPrice;
      } else {
        updated.push({ time: now, value: currentPrice });
      }
      return updated;
    });

    // Update latest candle
    setCandles((prev) => {
      if (prev.length === 0) return prev;
      const updated = [...prev];
      const lastCandle = updated[updated.length - 1];
      const candleTime = Math.floor(now / intervalSeconds) * intervalSeconds;

      if (lastCandle.time === candleTime) {
        // Update existing candle
        lastCandle.high = Math.max(lastCandle.high, currentPrice);
        lastCandle.low = Math.min(lastCandle.low, currentPrice);
        lastCandle.close = currentPrice;
      } else if (candleTime > lastCandle.time) {
        // Add new candle
        updated.push({
          time: candleTime,
          open: currentPrice,
          high: currentPrice,
          low: currentPrice,
          close: currentPrice,
        });
      }

      return updated;
    });
  }, [currentPrice, intervalSeconds]);

  return {
    candles,
    lineData,
    loading,
    hasRealData,
    refresh: loadHistory,
  };
}

export default usePriceHistory;
