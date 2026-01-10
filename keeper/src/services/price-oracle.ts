import { DFlowClient } from "../api/dflow";
import { KalshiClient } from "../api/kalshi";
import { MarketPrice } from "../types";

export interface PriceOracleConfig {
  dflowWeight: number; // 0-1, weight for DFlow price
  kalshiWeight: number; // 0-1, weight for Kalshi price
  maxPriceDeviation: number; // Max allowed deviation between sources (cents)
  staleThresholdMs: number; // Time after which price is considered stale
}

const DEFAULT_CONFIG: PriceOracleConfig = {
  dflowWeight: 0.6, // Prefer DFlow (on-chain)
  kalshiWeight: 0.4, // Kalshi as backup
  maxPriceDeviation: 5, // 5 cents max deviation
  staleThresholdMs: 30000, // 30 seconds
};

export class PriceOracle {
  private dflow: DFlowClient;
  private kalshi: KalshiClient;
  private config: PriceOracleConfig;
  private priceCache: Map<string, MarketPrice> = new Map();
  private subscribers: Map<string, Set<(price: MarketPrice) => void>> = new Map();

  constructor(
    dflow: DFlowClient,
    kalshi: KalshiClient,
    config: Partial<PriceOracleConfig> = {}
  ) {
    this.dflow = dflow;
    this.kalshi = kalshi;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Get the best available price for a market
   * Combines DFlow and Kalshi prices with configurable weights
   */
  async getPrice(ticker: string): Promise<MarketPrice> {
    const results = await Promise.allSettled([
      this.dflow.getPrice(ticker),
      this.kalshi.getPrice(ticker),
    ]);

    const dflowResult = results[0];
    const kalshiResult = results[1];

    const dflowPrice =
      dflowResult.status === "fulfilled" ? dflowResult.value : null;
    const kalshiPrice =
      kalshiResult.status === "fulfilled" ? kalshiResult.value : null;

    // If only one source available, use it
    if (!dflowPrice && !kalshiPrice) {
      throw new Error(`No price available for ${ticker} from any source`);
    }

    if (!dflowPrice) {
      console.log(`[Oracle] Using Kalshi-only price for ${ticker}`);
      return this.cacheAndReturn(kalshiPrice!);
    }

    if (!kalshiPrice) {
      console.log(`[Oracle] Using DFlow-only price for ${ticker}`);
      return this.cacheAndReturn(dflowPrice);
    }

    // Both sources available - check deviation
    const deviation = Math.abs(dflowPrice.price - kalshiPrice.price);
    if (deviation > this.config.maxPriceDeviation) {
      console.warn(
        `[Oracle] Price deviation for ${ticker}: DFlow=${dflowPrice.price}, Kalshi=${kalshiPrice.price} (${deviation}c)`
      );
      // Use the more confident source when deviation is high
      if (dflowPrice.confidence === "high" && kalshiPrice.confidence !== "high") {
        return this.cacheAndReturn(dflowPrice);
      }
      if (kalshiPrice.confidence === "high" && dflowPrice.confidence !== "high") {
        return this.cacheAndReturn(kalshiPrice);
      }
    }

    // Calculate weighted average
    const weightedPrice = Math.round(
      dflowPrice.price * this.config.dflowWeight +
        kalshiPrice.price * this.config.kalshiWeight
    );

    const combinedPrice: MarketPrice = {
      ticker,
      price: Math.max(1, Math.min(99, weightedPrice)),
      source: "combined",
      timestamp: Date.now(),
      confidence:
        dflowPrice.confidence === "high" && kalshiPrice.confidence === "high"
          ? "high"
          : dflowPrice.confidence === "high" || kalshiPrice.confidence === "high"
          ? "medium"
          : "low",
    };

    return this.cacheAndReturn(combinedPrice);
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
          console.error(`[Oracle] Failed to get price for ${ticker}:`, error);
        }
      })
    );

    return prices;
  }

  /**
   * Get cached price if available and not stale
   */
  getCachedPrice(ticker: string): MarketPrice | null {
    const cached = this.priceCache.get(ticker);
    if (!cached) return null;

    const age = Date.now() - cached.timestamp;
    if (age > this.config.staleThresholdMs) {
      return null; // Price is stale
    }

    return cached;
  }

  /**
   * Get price with fallback to cache
   */
  async getPriceWithCache(ticker: string): Promise<MarketPrice> {
    // First check cache
    const cached = this.getCachedPrice(ticker);
    if (cached && cached.confidence === "high") {
      return cached;
    }

    // Try to fetch fresh price
    try {
      return await this.getPrice(ticker);
    } catch (error) {
      // Return cached price even if stale
      if (cached) {
        console.warn(`[Oracle] Using stale cached price for ${ticker}`);
        return cached;
      }
      throw error;
    }
  }

  /**
   * Subscribe to real-time price updates for a market
   */
  subscribe(ticker: string, callback: (price: MarketPrice) => void): void {
    if (!this.subscribers.has(ticker)) {
      this.subscribers.set(ticker, new Set());

      // Subscribe to both sources
      this.dflow.subscribeToPrice(ticker, (price) => {
        this.handlePriceUpdate(ticker, price);
      });
      this.kalshi.subscribeToTicker(ticker, (price) => {
        this.handlePriceUpdate(ticker, price);
      });
    }

    this.subscribers.get(ticker)!.add(callback);
  }

  /**
   * Unsubscribe from price updates
   */
  unsubscribe(ticker: string, callback: (price: MarketPrice) => void): void {
    const subs = this.subscribers.get(ticker);
    if (subs) {
      subs.delete(callback);
      if (subs.size === 0) {
        this.subscribers.delete(ticker);
        this.dflow.unsubscribeFromPrice(ticker);
      }
    }
  }

  /**
   * Start polling for price updates
   */
  startPolling(tickers: string[], intervalMs: number): NodeJS.Timer {
    console.log(
      `[Oracle] Starting price polling for ${tickers.length} markets every ${intervalMs}ms`
    );

    return setInterval(async () => {
      const prices = await this.getPrices(tickers);
      prices.forEach((price, ticker) => {
        this.notifySubscribers(ticker, price);
      });
    }, intervalMs);
  }

  /**
   * Compare prices between DFlow and Kalshi
   */
  async comparePrices(
    ticker: string
  ): Promise<{ dflow: MarketPrice | null; kalshi: MarketPrice | null; deviation: number | null }> {
    const [dflowResult, kalshiResult] = await Promise.allSettled([
      this.dflow.getPrice(ticker),
      this.kalshi.getPrice(ticker),
    ]);

    const dflow = dflowResult.status === "fulfilled" ? dflowResult.value : null;
    const kalshi = kalshiResult.status === "fulfilled" ? kalshiResult.value : null;

    const deviation =
      dflow && kalshi ? Math.abs(dflow.price - kalshi.price) : null;

    return { dflow, kalshi, deviation };
  }

  /**
   * Health check for all sources
   */
  async healthCheck(): Promise<{ dflow: boolean; kalshi: boolean }> {
    const [dflowOk, kalshiOk] = await Promise.all([
      this.dflow.healthCheck(),
      this.kalshi.healthCheck(),
    ]);
    return { dflow: dflowOk, kalshi: kalshiOk };
  }

  private cacheAndReturn(price: MarketPrice): MarketPrice {
    this.priceCache.set(price.ticker, price);
    return price;
  }

  private handlePriceUpdate(ticker: string, price: MarketPrice): void {
    // Update cache
    const existing = this.priceCache.get(ticker);
    if (!existing || price.timestamp > existing.timestamp) {
      this.priceCache.set(ticker, price);
    }

    // Notify subscribers
    this.notifySubscribers(ticker, price);
  }

  private notifySubscribers(ticker: string, price: MarketPrice): void {
    const subs = this.subscribers.get(ticker);
    if (subs) {
      subs.forEach((callback) => {
        try {
          callback(price);
        } catch (error) {
          console.error(`[Oracle] Subscriber callback error:`, error);
        }
      });
    }
  }
}

export default PriceOracle;
