"use client";

import { useState, useEffect, useCallback, useRef } from "react";

export type OrderType = "stop_loss" | "take_profit";
export type OrderStatus = "pending" | "triggered" | "executed" | "cancelled" | "failed";

export interface ConditionalOrder {
  id?: number;
  visibleId: string;
  walletAddress: string;
  marketId: string;
  positionPublicKey: string;
  orderType: OrderType;
  triggerPrice: number;
  side: "long" | "short";
  size: number;
  createdAt: number;
  status: OrderStatus;
  triggeredAt?: number;
  executedAt?: number;
  txSignature?: string;
  error?: string;
}

const DB_NAME = "PredictionPerpsDB";
const DB_VERSION = 3; // Bump version to add new store
const ORDERS_STORE = "conditionalOrders";

// Initialize IndexedDB with conditional orders store
function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // Create conditional orders store
      if (!db.objectStoreNames.contains(ORDERS_STORE)) {
        const store = db.createObjectStore(ORDERS_STORE, {
          keyPath: "id",
          autoIncrement: true,
        });

        store.createIndex("walletAddress", "walletAddress", { unique: false });
        store.createIndex("marketId", "marketId", { unique: false });
        store.createIndex("status", "status", { unique: false });
        store.createIndex("wallet_status", ["walletAddress", "status"], { unique: false });
        store.createIndex("position", "positionPublicKey", { unique: false });
      }

      // Keep existing stores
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

      if (!db.objectStoreNames.contains("priceHistory")) {
        const priceStore = db.createObjectStore("priceHistory", {
          keyPath: ["marketId", "timestamp"],
        });
        priceStore.createIndex("marketId", "marketId", { unique: false });
        priceStore.createIndex("timestamp", "timestamp", { unique: false });
        priceStore.createIndex("market_time", ["marketId", "timestamp"], { unique: true });
      }
    };
  });
}

// Add a conditional order
async function addOrder(order: Omit<ConditionalOrder, "id">): Promise<ConditionalOrder> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ORDERS_STORE, "readwrite");
    const store = tx.objectStore(ORDERS_STORE);
    const request = store.add(order);

    request.onsuccess = () => {
      resolve({ ...order, id: request.result as number });
    };
    request.onerror = () => reject(request.error);
  });
}

// Get all pending orders for a wallet
async function getPendingOrders(walletAddress: string): Promise<ConditionalOrder[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ORDERS_STORE, "readonly");
    const store = tx.objectStore(ORDERS_STORE);
    const index = store.index("wallet_status");
    const request = index.getAll([walletAddress, "pending"]);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Get all orders for a wallet
async function getAllOrders(walletAddress: string): Promise<ConditionalOrder[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ORDERS_STORE, "readonly");
    const store = tx.objectStore(ORDERS_STORE);
    const index = store.index("walletAddress");
    const request = index.getAll(walletAddress);

    request.onsuccess = () => {
      const orders = request.result.sort((a, b) => b.createdAt - a.createdAt);
      resolve(orders);
    };
    request.onerror = () => reject(request.error);
  });
}

// Get orders for a specific position
async function getOrdersForPosition(positionPublicKey: string): Promise<ConditionalOrder[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ORDERS_STORE, "readonly");
    const store = tx.objectStore(ORDERS_STORE);
    const index = store.index("position");
    const request = index.getAll(positionPublicKey);

    request.onsuccess = () => resolve(request.result.filter((o) => o.status === "pending"));
    request.onerror = () => reject(request.error);
  });
}

// Update an order
async function updateOrder(id: number, updates: Partial<ConditionalOrder>): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ORDERS_STORE, "readwrite");
    const store = tx.objectStore(ORDERS_STORE);
    const getRequest = store.get(id);

    getRequest.onsuccess = () => {
      const order = getRequest.result;
      if (!order) {
        reject(new Error("Order not found"));
        return;
      }

      const updatedOrder = { ...order, ...updates };
      const putRequest = store.put(updatedOrder);

      putRequest.onsuccess = () => resolve();
      putRequest.onerror = () => reject(putRequest.error);
    };

    getRequest.onerror = () => reject(getRequest.error);
  });
}

// Delete an order
async function deleteOrder(id: number): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ORDERS_STORE, "readwrite");
    const store = tx.objectStore(ORDERS_STORE);
    const request = store.delete(id);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export interface UseConditionalOrdersOptions {
  walletAddress?: string;
  onTrigger?: (order: ConditionalOrder) => Promise<string | null>;
}

export function useConditionalOrders({
  walletAddress,
  onTrigger,
}: UseConditionalOrdersOptions) {
  const [orders, setOrders] = useState<ConditionalOrder[]>([]);
  const [pendingOrders, setPendingOrders] = useState<ConditionalOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const priceCache = useRef<Map<string, number>>(new Map());
  const monitoringInterval = useRef<NodeJS.Timeout | null>(null);

  // Load orders on mount
  useEffect(() => {
    if (!walletAddress) {
      setOrders([]);
      setPendingOrders([]);
      setLoading(false);
      return;
    }

    async function loadOrders() {
      if (!walletAddress) return;
      setLoading(true);
      try {
        const [all, pending] = await Promise.all([
          getAllOrders(walletAddress),
          getPendingOrders(walletAddress),
        ]);
        setOrders(all);
        setPendingOrders(pending);
      } catch (err) {
        console.error("Failed to load conditional orders:", err);
      } finally {
        setLoading(false);
      }
    }

    loadOrders();
  }, [walletAddress]);

  // Create a new conditional order
  const createOrder = useCallback(
    async (params: {
      marketId: string;
      positionPublicKey: string;
      orderType: OrderType;
      triggerPrice: number;
      side: "long" | "short";
      size: number;
    }) => {
      if (!walletAddress) return null;

      try {
        const order = await addOrder({
          visibleId: `${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
          walletAddress,
          marketId: params.marketId,
          positionPublicKey: params.positionPublicKey,
          orderType: params.orderType,
          triggerPrice: params.triggerPrice,
          side: params.side,
          size: params.size,
          createdAt: Date.now(),
          status: "pending",
        });

        setOrders((prev) => [order, ...prev]);
        setPendingOrders((prev) => [order, ...prev]);

        return order;
      } catch (err) {
        console.error("Failed to create conditional order:", err);
        return null;
      }
    },
    [walletAddress]
  );

  // Cancel an order
  const cancelOrder = useCallback(
    async (orderId: number) => {
      try {
        await updateOrder(orderId, {
          status: "cancelled",
        });

        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, status: "cancelled" as OrderStatus } : o))
        );
        setPendingOrders((prev) => prev.filter((o) => o.id !== orderId));

        return true;
      } catch (err) {
        console.error("Failed to cancel order:", err);
        return false;
      }
    },
    []
  );

  // Check if order should trigger
  const checkTrigger = useCallback(
    (order: ConditionalOrder, currentPrice: number): boolean => {
      if (order.orderType === "stop_loss") {
        // Stop loss triggers when price moves against position
        if (order.side === "long") {
          return currentPrice <= order.triggerPrice;
        } else {
          return currentPrice >= order.triggerPrice;
        }
      } else {
        // Take profit triggers when price moves in favor
        if (order.side === "long") {
          return currentPrice >= order.triggerPrice;
        } else {
          return currentPrice <= order.triggerPrice;
        }
      }
    },
    []
  );

  // Update price and check triggers
  const updatePrice = useCallback(
    async (marketId: string, price: number) => {
      priceCache.current.set(marketId, price);

      // Check all pending orders for this market
      const marketOrders = pendingOrders.filter((o) => o.marketId === marketId);

      for (const order of marketOrders) {
        if (order.id && checkTrigger(order, price)) {
          // Mark as triggered
          await updateOrder(order.id, {
            status: "triggered",
            triggeredAt: Date.now(),
          });

          // Execute via callback
          if (onTrigger) {
            try {
              const tx = await onTrigger(order);
              if (tx) {
                await updateOrder(order.id, {
                  status: "executed",
                  executedAt: Date.now(),
                  txSignature: tx,
                });
              } else {
                await updateOrder(order.id, {
                  status: "failed",
                  error: "Transaction failed",
                });
              }
            } catch (err: any) {
              await updateOrder(order.id, {
                status: "failed",
                error: err.message || "Unknown error",
              });
            }
          }

          // Update local state
          setOrders((prev) =>
            prev.map((o) =>
              o.id === order.id ? { ...o, status: "triggered" as OrderStatus } : o
            )
          );
          setPendingOrders((prev) => prev.filter((o) => o.id !== order.id));
        }
      }
    },
    [pendingOrders, checkTrigger, onTrigger]
  );

  // Get orders for a specific position
  const getPositionOrders = useCallback(
    (positionPublicKey: string): ConditionalOrder[] => {
      return pendingOrders.filter((o) => o.positionPublicKey === positionPublicKey);
    },
    [pendingOrders]
  );

  // Clean up old executed/cancelled orders
  const cleanupOldOrders = useCallback(async () => {
    if (!walletAddress) return;

    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;

    try {
      const allOrders = await getAllOrders(walletAddress);
      const toDelete = allOrders.filter(
        (o) =>
          (o.status === "executed" || o.status === "cancelled" || o.status === "failed") &&
          o.createdAt < oneDayAgo
      );

      for (const order of toDelete) {
        if (order.id) {
          await deleteOrder(order.id);
        }
      }

      if (toDelete.length > 0) {
        setOrders((prev) => prev.filter((o) => !toDelete.find((d) => d.id === o.id)));
      }
    } catch (err) {
      console.error("Failed to cleanup old orders:", err);
    }
  }, [walletAddress]);

  // Cleanup on mount
  useEffect(() => {
    cleanupOldOrders();
  }, [cleanupOldOrders]);

  return {
    orders,
    pendingOrders,
    loading,
    createOrder,
    cancelOrder,
    updatePrice,
    getPositionOrders,
    checkTrigger,
  };
}

export default useConditionalOrders;
