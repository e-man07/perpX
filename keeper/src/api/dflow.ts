import axios, { AxiosInstance } from "axios";
import WebSocket from "ws";
import {
  DFlowMarket,
  DFlowMarketsResponse,
  DFlowOrderbook,
  DFlowOutcomeMints,
  DFlowEvent,
  MarketPrice,
} from "../types";

export class DFlowClient {
  private client: AxiosInstance;
  private wsUrl: string;
  private ws: WebSocket | null = null;
  private priceCallbacks: Map<string, (price: MarketPrice) => void> = new Map();
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;

  constructor(baseUrl: string, apiKey?: string, wsUrl?: string) {
    this.client = axios.create({
      baseURL: baseUrl,
      headers: apiKey
        ? {
            "x-api-key": apiKey,
            "Content-Type": "application/json",
          }
        : {
            "Content-Type": "application/json",
          },
      timeout: 10000,
    });
    this.wsUrl = wsUrl || baseUrl.replace("https://", "wss://") + "/api/v1/ws";
  }

  // ============== Market Data ==============

  /**
   * Get events with nested markets (recommended approach)
   * Use status filter: "active" for trading, "upcoming" for coming soon
   */
  async getEvents(params?: {
    status?: "active" | "upcoming" | "settled";
    withNestedMarkets?: boolean;
    cursor?: string;
    limit?: number;
  }): Promise<{ events: DFlowEvent[]; cursor?: string }> {
    const queryParams: Record<string, string | number | boolean> = {
      withNestedMarkets: params?.withNestedMarkets ?? true,
      limit: params?.limit ?? 100,
    };
    if (params?.status) queryParams.status = params.status;
    if (params?.cursor) queryParams.cursor = params.cursor;

    const response = await this.client.get("/api/v1/events", { params: queryParams });
    return response.data;
  }

  /**
   * Get all available markets with pagination
   */
  async getMarkets(cursor?: string, limit = 100): Promise<DFlowMarketsResponse> {
    const params: Record<string, string | number> = { limit };
    if (cursor) params.cursor = cursor;

    const response = await this.client.get("/api/v1/markets", { params });
    return response.data;
  }

  /**
   * Get all markets (handles pagination automatically)
   * Uses events endpoint with nested markets for better data
   */
  async getAllMarkets(): Promise<DFlowMarket[]> {
    const allMarkets: DFlowMarket[] = [];
    let cursor: string | undefined;

    do {
      const response = await this.getEvents({
        status: "active",
        withNestedMarkets: true,
        cursor,
        limit: 200
      });

      // Extract markets from events
      for (const event of response.events) {
        if (event.markets) {
          allMarkets.push(...event.markets);
        }
      }
      cursor = response.cursor;
    } while (cursor);

    return allMarkets;
  }

  /**
   * Get a specific market by ticker
   */
  async getMarket(ticker: string): Promise<DFlowMarket> {
    const response = await this.client.get(`/api/v1/market/${ticker}`);
    return response.data.market || response.data;
  }

  /**
   * Get market by mint address
   */
  async getMarketByMint(mintAddress: string): Promise<DFlowMarket> {
    const response = await this.client.get(`/api/v1/market/by-mint/${mintAddress}`);
    return response.data.market || response.data;
  }

  /**
   * Get markets by status
   */
  async getMarketsByStatus(
    status: "open" | "closed" | "settled"
  ): Promise<DFlowMarket[]> {
    const allMarkets = await this.getAllMarkets();
    return allMarkets.filter((m) => m.status === status);
  }

  // ============== Orderbook & Prices ==============

  /**
   * Get orderbook for a market
   */
  async getOrderbook(ticker: string): Promise<DFlowOrderbook> {
    const response = await this.client.get(`/api/v1/orderbook/${ticker}`);
    return response.data;
  }

  /**
   * Get current price for a market (mid-price from orderbook)
   */
  async getPrice(ticker: string): Promise<MarketPrice> {
    try {
      const orderbook = await this.getOrderbook(ticker);

      // Calculate mid-price
      let price: number;
      let confidence: "high" | "medium" | "low";

      if (orderbook.yes_bids.length > 0 && orderbook.no_bids.length > 0) {
        // Best bid for YES + (100 - best bid for NO) / 2
        const yesBest = orderbook.yes_bids[0].price;
        const noBest = orderbook.no_bids[0].price;
        const impliedAsk = 100 - noBest;
        price = Math.round((yesBest + impliedAsk) / 2);
        confidence = "high";
      } else if (orderbook.mid_price) {
        price = Math.round(orderbook.mid_price);
        confidence = "medium";
      } else {
        // Fallback to market data
        const market = await this.getMarket(ticker);
        price = market.yes_price;
        confidence = "low";
      }

      return {
        ticker,
        price: Math.max(1, Math.min(99, price)), // Clamp to valid range
        source: "dflow",
        timestamp: Date.now(),
        confidence,
      };
    } catch (error) {
      console.error(`[DFlow] Error fetching price for ${ticker}:`, error);
      throw error;
    }
  }

  /**
   * Get prices for multiple markets
   */
  async getPrices(tickers: string[]): Promise<Map<string, MarketPrice>> {
    const prices = new Map<string, MarketPrice>();

    await Promise.all(
      tickers.map(async (ticker) => {
        try {
          const price = await this.getPrice(ticker);
          prices.set(ticker, price);
        } catch (error) {
          console.error(`[DFlow] Failed to get price for ${ticker}`);
        }
      })
    );

    return prices;
  }

  // ============== Token Mints ==============

  /**
   * Get SPL token mint addresses for a market's outcomes
   */
  async getOutcomeMints(ticker: string): Promise<DFlowOutcomeMints> {
    const response = await this.client.get("/api/v1/outcome_mints", {
      params: { ticker },
    });
    return response.data;
  }

  // ============== WebSocket ==============

  /**
   * Connect to WebSocket for real-time price updates
   */
  connectWebSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(this.wsUrl);

        this.ws.on("open", () => {
          console.log("[DFlow] WebSocket connected");
          this.reconnectAttempts = 0;
          resolve();
        });

        this.ws.on("message", (data: Buffer) => {
          try {
            const message = JSON.parse(data.toString());
            this.handleWsMessage(message);
          } catch (error) {
            console.error("[DFlow] Failed to parse WS message:", error);
          }
        });

        this.ws.on("close", () => {
          console.log("[DFlow] WebSocket closed");
          this.handleReconnect();
        });

        this.ws.on("error", (error) => {
          console.error("[DFlow] WebSocket error:", error);
          reject(error);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Subscribe to price updates for a market
   */
  subscribeToPrice(ticker: string, callback: (price: MarketPrice) => void): void {
    this.priceCallbacks.set(ticker, callback);

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: "subscribe",
          channel: "prices",
          ticker,
        })
      );
    }
  }

  /**
   * Unsubscribe from price updates
   */
  unsubscribeFromPrice(ticker: string): void {
    this.priceCallbacks.delete(ticker);

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: "unsubscribe",
          channel: "prices",
          ticker,
        })
      );
    }
  }

  /**
   * Close WebSocket connection
   */
  closeWebSocket(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private handleWsMessage(message: any): void {
    if (message.type === "price" && message.ticker) {
      const callback = this.priceCallbacks.get(message.ticker);
      if (callback) {
        callback({
          ticker: message.ticker,
          price: message.price,
          source: "dflow",
          timestamp: message.timestamp || Date.now(),
          confidence: "high",
        });
      }
    }
  }

  private handleReconnect(): void {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
      console.log(
        `[DFlow] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`
      );
      setTimeout(() => this.connectWebSocket(), delay);
    } else {
      console.error("[DFlow] Max reconnection attempts reached");
    }
  }

  // ============== Health Check ==============

  async healthCheck(): Promise<boolean> {
    try {
      await this.client.get("/api/v1/markets", { params: { limit: 1 } });
      return true;
    } catch {
      return false;
    }
  }
}

export default DFlowClient;
