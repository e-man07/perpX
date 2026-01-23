"use client";

import { useState } from "react";
import { OrderType, ConditionalOrder } from "@/hooks/useConditionalOrders";

interface ConditionalOrderFormProps {
  marketId: string;
  positionPublicKey: string;
  side: "long" | "short";
  size: number;
  entryPrice: number;
  currentPrice: number;
  liquidationPrice: number;
  existingOrders: ConditionalOrder[];
  onCreateOrder: (params: {
    orderType: OrderType;
    triggerPrice: number;
    size: number;
  }) => Promise<ConditionalOrder | null>;
  onCancelOrder: (orderId: number) => Promise<boolean>;
}

export function ConditionalOrderForm({
  marketId,
  positionPublicKey,
  side,
  size,
  entryPrice,
  currentPrice,
  liquidationPrice,
  existingOrders,
  onCreateOrder,
  onCancelOrder,
}: ConditionalOrderFormProps) {
  const [orderType, setOrderType] = useState<OrderType>("stop_loss");
  const [triggerPrice, setTriggerPrice] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Calculate suggested prices
  const suggestedStopLoss = side === "long"
    ? Math.max(liquidationPrice + 2, entryPrice - 5)
    : Math.min(liquidationPrice - 2, entryPrice + 5);

  const suggestedTakeProfit = side === "long"
    ? entryPrice + 10
    : entryPrice - 10;

  const validatePrice = (price: number): string | null => {
    if (price <= 0 || price >= 100) {
      return "Price must be between 1 and 99";
    }

    if (orderType === "stop_loss") {
      if (side === "long" && price >= entryPrice) {
        return "Stop loss must be below entry price for long positions";
      }
      if (side === "short" && price <= entryPrice) {
        return "Stop loss must be above entry price for short positions";
      }
      if (side === "long" && price <= liquidationPrice) {
        return "Stop loss should be above liquidation price";
      }
      if (side === "short" && price >= liquidationPrice) {
        return "Stop loss should be below liquidation price";
      }
    }

    if (orderType === "take_profit") {
      if (side === "long" && price <= entryPrice) {
        return "Take profit must be above entry price for long positions";
      }
      if (side === "short" && price >= entryPrice) {
        return "Take profit must be below entry price for short positions";
      }
    }

    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const price = parseFloat(triggerPrice);
    if (isNaN(price)) {
      setError("Please enter a valid price");
      return;
    }

    const validationError = validatePrice(price);
    if (validationError) {
      setError(validationError);
      return;
    }

    // Check for duplicate orders
    const existingOfType = existingOrders.find(
      (o) => o.orderType === orderType && o.status === "pending"
    );
    if (existingOfType) {
      setError(`You already have a pending ${orderType.replace("_", " ")} order`);
      return;
    }

    setLoading(true);

    try {
      const order = await onCreateOrder({
        orderType,
        triggerPrice: price,
        size,
      });

      if (order) {
        setTriggerPrice("");
      } else {
        setError("Failed to create order");
      }
    } catch (err: any) {
      setError(err.message || "Failed to create order");
    } finally {
      setLoading(false);
    }
  };

  const handleQuickSet = (price: number) => {
    setTriggerPrice(price.toString());
  };

  const pendingOrders = existingOrders.filter((o) => o.status === "pending");
  const hasStopLoss = pendingOrders.some((o) => o.orderType === "stop_loss");
  const hasTakeProfit = pendingOrders.some((o) => o.orderType === "take_profit");

  return (
    <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4">
      <h4 className="text-sm font-medium text-white mb-4">Conditional Orders</h4>

      {/* Existing Orders */}
      {pendingOrders.length > 0 && (
        <div className="mb-4 space-y-2">
          {pendingOrders.map((order) => (
            <div
              key={order.id}
              className={`flex items-center justify-between p-3 rounded-lg ${
                order.orderType === "stop_loss"
                  ? "bg-red-500/10 border border-red-500/30"
                  : "bg-green-500/10 border border-green-500/30"
              }`}
            >
              <div>
                <span
                  className={`text-xs font-medium ${
                    order.orderType === "stop_loss" ? "text-red-400" : "text-green-400"
                  }`}
                >
                  {order.orderType === "stop_loss" ? "Stop Loss" : "Take Profit"}
                </span>
                <div className="text-white font-mono">
                  @ {order.triggerPrice}¢
                </div>
              </div>
              <button
                onClick={() => order.id && onCancelOrder(order.id)}
                className="text-gray-400 hover:text-red-400 transition-colors"
                title="Cancel order"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Create Order Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Order Type Tabs */}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setOrderType("stop_loss")}
            disabled={hasStopLoss}
            className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-colors ${
              orderType === "stop_loss"
                ? "bg-red-500 text-white"
                : "bg-gray-700/50 text-gray-400 hover:text-white"
            } ${hasStopLoss ? "opacity-50 cursor-not-allowed" : ""}`}
          >
            Stop Loss
          </button>
          <button
            type="button"
            onClick={() => setOrderType("take_profit")}
            disabled={hasTakeProfit}
            className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-colors ${
              orderType === "take_profit"
                ? "bg-green-500 text-white"
                : "bg-gray-700/50 text-gray-400 hover:text-white"
            } ${hasTakeProfit ? "opacity-50 cursor-not-allowed" : ""}`}
          >
            Take Profit
          </button>
        </div>

        {/* Price Input */}
        <div>
          <label className="block text-sm text-gray-400 mb-2">
            Trigger Price (¢)
          </label>
          <div className="relative">
            <input
              type="number"
              value={triggerPrice}
              onChange={(e) => setTriggerPrice(e.target.value)}
              placeholder={
                orderType === "stop_loss"
                  ? suggestedStopLoss.toString()
                  : suggestedTakeProfit.toString()
              }
              step="0.5"
              min="1"
              max="99"
              className="w-full bg-gray-700/50 border border-gray-600 rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-kalshi"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500">¢</span>
          </div>

          {/* Quick Set Buttons */}
          <div className="flex gap-2 mt-2">
            {orderType === "stop_loss" ? (
              <>
                <button
                  type="button"
                  onClick={() => handleQuickSet(suggestedStopLoss)}
                  className="text-xs px-2 py-1 bg-gray-700/50 text-gray-400 rounded hover:text-white"
                >
                  Suggested ({suggestedStopLoss}¢)
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSet(Math.round(liquidationPrice + 3))}
                  className="text-xs px-2 py-1 bg-gray-700/50 text-gray-400 rounded hover:text-white"
                >
                  Near Liq ({Math.round(liquidationPrice + 3)}¢)
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleQuickSet(suggestedTakeProfit)}
                  className="text-xs px-2 py-1 bg-gray-700/50 text-gray-400 rounded hover:text-white"
                >
                  +10¢ Profit
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleQuickSet(
                      side === "long" ? entryPrice + 20 : entryPrice - 20
                    )
                  }
                  className="text-xs px-2 py-1 bg-gray-700/50 text-gray-400 rounded hover:text-white"
                >
                  +20¢ Profit
                </button>
              </>
            )}
          </div>
        </div>

        {/* Info */}
        <div className="text-xs text-gray-500 space-y-1">
          <div className="flex justify-between">
            <span>Entry Price:</span>
            <span className="text-gray-400">{entryPrice}¢</span>
          </div>
          <div className="flex justify-between">
            <span>Current Price:</span>
            <span className="text-gray-400">{currentPrice}¢</span>
          </div>
          <div className="flex justify-between">
            <span>Liquidation Price:</span>
            <span className="text-red-400">{liquidationPrice}¢</span>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        {/* Submit Button */}
        <button
          type="submit"
          disabled={loading || !triggerPrice || (orderType === "stop_loss" && hasStopLoss) || (orderType === "take_profit" && hasTakeProfit)}
          className={`w-full py-3 rounded-lg font-medium transition-colors ${
            orderType === "stop_loss"
              ? "bg-red-500 hover:bg-red-600 text-white"
              : "bg-green-500 hover:bg-green-600 text-white"
          } disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          {loading
            ? "Creating..."
            : `Set ${orderType === "stop_loss" ? "Stop Loss" : "Take Profit"}`}
        </button>
      </form>

      {/* Info Text */}
      <p className="text-xs text-gray-500 mt-4">
        {orderType === "stop_loss"
          ? "Automatically closes your position if the price drops to the trigger level, limiting your losses."
          : "Automatically closes your position when the price reaches your profit target."}
      </p>
    </div>
  );
}

export default ConditionalOrderForm;
