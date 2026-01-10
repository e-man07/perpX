import { DFlowMarket, DFlowMarketsResponse, DFlowOrderbook, DFlowOutcomeMints, DFlowEvent, MarketPrice } from "../types";
export declare class DFlowClient {
    private client;
    private wsUrl;
    private ws;
    private priceCallbacks;
    private reconnectAttempts;
    private maxReconnectAttempts;
    constructor(baseUrl: string, apiKey?: string, wsUrl?: string);
    /**
     * Get events with nested markets (recommended approach)
     * Use status filter: "active" for trading, "upcoming" for coming soon
     */
    getEvents(params?: {
        status?: "active" | "upcoming" | "settled";
        withNestedMarkets?: boolean;
        cursor?: string;
        limit?: number;
    }): Promise<{
        events: DFlowEvent[];
        cursor?: string;
    }>;
    /**
     * Get all available markets with pagination
     */
    getMarkets(cursor?: string, limit?: number): Promise<DFlowMarketsResponse>;
    /**
     * Get all markets (handles pagination automatically)
     * Uses events endpoint with nested markets for better data
     */
    getAllMarkets(): Promise<DFlowMarket[]>;
    /**
     * Get a specific market by ticker
     */
    getMarket(ticker: string): Promise<DFlowMarket>;
    /**
     * Get market by mint address
     */
    getMarketByMint(mintAddress: string): Promise<DFlowMarket>;
    /**
     * Get markets by status
     */
    getMarketsByStatus(status: "open" | "closed" | "settled"): Promise<DFlowMarket[]>;
    /**
     * Get orderbook for a market
     */
    getOrderbook(ticker: string): Promise<DFlowOrderbook>;
    /**
     * Get current price for a market (mid-price from orderbook)
     */
    getPrice(ticker: string): Promise<MarketPrice>;
    /**
     * Get prices for multiple markets
     */
    getPrices(tickers: string[]): Promise<Map<string, MarketPrice>>;
    /**
     * Get SPL token mint addresses for a market's outcomes
     */
    getOutcomeMints(ticker: string): Promise<DFlowOutcomeMints>;
    /**
     * Connect to WebSocket for real-time price updates
     */
    connectWebSocket(): Promise<void>;
    /**
     * Subscribe to price updates for a market
     */
    subscribeToPrice(ticker: string, callback: (price: MarketPrice) => void): void;
    /**
     * Unsubscribe from price updates
     */
    unsubscribeFromPrice(ticker: string): void;
    /**
     * Close WebSocket connection
     */
    closeWebSocket(): void;
    private handleWsMessage;
    private handleReconnect;
    healthCheck(): Promise<boolean>;
}
export default DFlowClient;
//# sourceMappingURL=dflow.d.ts.map