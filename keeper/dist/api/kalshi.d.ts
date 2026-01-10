import { KalshiMarket, KalshiMarketsResponse, KalshiOrderbook, KalshiEvent, MarketPrice, SettlementResult } from "../types";
export declare class KalshiClient {
    private client;
    private wsUrl;
    private ws;
    private priceCallbacks;
    constructor(baseUrl: string, apiKey?: string);
    /**
     * Get markets with optional filters
     */
    getMarkets(params?: {
        status?: "unopened" | "open" | "closed" | "settled";
        series_ticker?: string;
        event_ticker?: string;
        cursor?: string;
        limit?: number;
    }): Promise<KalshiMarketsResponse>;
    /**
     * Get all markets with a specific status (handles pagination)
     */
    getAllMarketsByStatus(status: "unopened" | "open" | "closed" | "settled"): Promise<KalshiMarket[]>;
    /**
     * Get a specific market by ticker
     */
    getMarket(ticker: string): Promise<KalshiMarket>;
    /**
     * Get an event with all its markets
     */
    getEvent(eventTicker: string): Promise<KalshiEvent>;
    /**
     * Get series information
     */
    getSeries(seriesTicker: string): Promise<any>;
    /**
     * Get orderbook for a market
     */
    getOrderbook(ticker: string): Promise<KalshiOrderbook>;
    /**
     * Get current price for a market
     */
    getPrice(ticker: string): Promise<MarketPrice>;
    /**
     * Get prices for multiple markets
     */
    getPrices(tickers: string[]): Promise<Map<string, MarketPrice>>;
    /**
     * Check if a market is settled and get the result
     */
    getSettlementResult(ticker: string): Promise<SettlementResult>;
    /**
     * Get all recently settled markets
     */
    getSettledMarkets(): Promise<KalshiMarket[]>;
    /**
     * Check settlements for multiple markets
     */
    checkSettlements(tickers: string[]): Promise<SettlementResult[]>;
    /**
     * Get recent trades for a market
     */
    getTrades(ticker: string, limit?: number): Promise<Array<{
        trade_id: string;
        ticker: string;
        count: number;
        yes_price: number;
        no_price: number;
        created_time: string;
    }>>;
    /**
     * Get candlestick data for a market
     */
    getCandlesticks(ticker: string, period?: "1m" | "5m" | "1h" | "1d", limit?: number): Promise<Array<{
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
        timestamp: string;
    }>>;
    /**
     * Connect to WebSocket for real-time updates
     */
    connectWebSocket(): Promise<void>;
    /**
     * Subscribe to ticker updates
     */
    subscribeToTicker(ticker: string, callback: (price: MarketPrice) => void): void;
    /**
     * Subscribe to orderbook updates
     */
    subscribeToOrderbook(ticker: string): void;
    /**
     * Close WebSocket connection
     */
    closeWebSocket(): void;
    private handleWsMessage;
    /**
     * Get markets by category
     */
    getMarketsByCategory(category: string): Promise<KalshiMarket[]>;
    /**
     * Search markets by title
     */
    searchMarkets(query: string): Promise<KalshiMarket[]>;
    healthCheck(): Promise<boolean>;
}
export default KalshiClient;
//# sourceMappingURL=kalshi.d.ts.map