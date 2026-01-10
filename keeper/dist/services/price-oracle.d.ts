import { DFlowClient } from "../api/dflow";
import { KalshiClient } from "../api/kalshi";
import { MarketPrice } from "../types";
export interface PriceOracleConfig {
    dflowWeight: number;
    kalshiWeight: number;
    maxPriceDeviation: number;
    staleThresholdMs: number;
}
export declare class PriceOracle {
    private dflow;
    private kalshi;
    private config;
    private priceCache;
    private subscribers;
    constructor(dflow: DFlowClient, kalshi: KalshiClient, config?: Partial<PriceOracleConfig>);
    /**
     * Get the best available price for a market
     * Combines DFlow and Kalshi prices with configurable weights
     */
    getPrice(ticker: string): Promise<MarketPrice>;
    /**
     * Get prices for multiple markets
     */
    getPrices(tickers: string[]): Promise<Map<string, MarketPrice>>;
    /**
     * Get cached price if available and not stale
     */
    getCachedPrice(ticker: string): MarketPrice | null;
    /**
     * Get price with fallback to cache
     */
    getPriceWithCache(ticker: string): Promise<MarketPrice>;
    /**
     * Subscribe to real-time price updates for a market
     */
    subscribe(ticker: string, callback: (price: MarketPrice) => void): void;
    /**
     * Unsubscribe from price updates
     */
    unsubscribe(ticker: string, callback: (price: MarketPrice) => void): void;
    /**
     * Start polling for price updates
     */
    startPolling(tickers: string[], intervalMs: number): NodeJS.Timer;
    /**
     * Compare prices between DFlow and Kalshi
     */
    comparePrices(ticker: string): Promise<{
        dflow: MarketPrice | null;
        kalshi: MarketPrice | null;
        deviation: number | null;
    }>;
    /**
     * Health check for all sources
     */
    healthCheck(): Promise<{
        dflow: boolean;
        kalshi: boolean;
    }>;
    private cacheAndReturn;
    private handlePriceUpdate;
    private notifySubscribers;
}
export default PriceOracle;
//# sourceMappingURL=price-oracle.d.ts.map