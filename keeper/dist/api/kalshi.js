"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.KalshiClient = void 0;
const axios_1 = __importDefault(require("axios"));
const ws_1 = __importDefault(require("ws"));
class KalshiClient {
    constructor(baseUrl, apiKey) {
        this.ws = null;
        this.priceCallbacks = new Map();
        this.client = axios_1.default.create({
            baseURL: baseUrl,
            headers: apiKey
                ? {
                    Authorization: `Bearer ${apiKey}`,
                    "Content-Type": "application/json",
                }
                : {
                    "Content-Type": "application/json",
                },
            timeout: 10000,
        });
        // Kalshi WebSocket URL
        this.wsUrl = "wss://api.elections.kalshi.com/trade-api/ws/v2";
    }
    // ============== Market Data ==============
    /**
     * Get markets with optional filters
     */
    async getMarkets(params) {
        const response = await this.client.get("/markets", { params });
        return response.data;
    }
    /**
     * Get all markets with a specific status (handles pagination)
     */
    async getAllMarketsByStatus(status) {
        const allMarkets = [];
        let cursor;
        do {
            const response = await this.getMarkets({ status, cursor, limit: 200 });
            allMarkets.push(...response.markets);
            cursor = response.cursor;
        } while (cursor);
        return allMarkets;
    }
    /**
     * Get a specific market by ticker
     */
    async getMarket(ticker) {
        const response = await this.client.get(`/markets/${ticker}`);
        return response.data.market;
    }
    /**
     * Get an event with all its markets
     */
    async getEvent(eventTicker) {
        const response = await this.client.get(`/events/${eventTicker}`);
        return response.data.event;
    }
    /**
     * Get series information
     */
    async getSeries(seriesTicker) {
        const response = await this.client.get(`/series/${seriesTicker}`);
        return response.data.series;
    }
    // ============== Orderbook & Prices ==============
    /**
     * Get orderbook for a market
     */
    async getOrderbook(ticker) {
        const response = await this.client.get(`/markets/${ticker}/orderbook`);
        return {
            ticker,
            yes: response.data.orderbook.yes || [],
            no: response.data.orderbook.no || [],
        };
    }
    /**
     * Get current price for a market
     */
    async getPrice(ticker) {
        try {
            // First try orderbook for most accurate price
            const orderbook = await this.getOrderbook(ticker);
            let price;
            let confidence;
            if (orderbook.yes.length > 0 && orderbook.no.length > 0) {
                // Calculate mid-price from orderbook
                const yesBest = orderbook.yes[0].price;
                const noBest = orderbook.no[0].price;
                // YES bid + (100 - NO bid) / 2 gives mid-price
                const impliedAsk = 100 - noBest;
                price = Math.round((yesBest + impliedAsk) / 2);
                confidence = "high";
            }
            else if (orderbook.yes.length > 0) {
                price = orderbook.yes[0].price;
                confidence = "medium";
            }
            else {
                // Fallback to last traded price
                const market = await this.getMarket(ticker);
                price = market.last_price || market.yes_bid || 50;
                confidence = "low";
            }
            return {
                ticker,
                price: Math.max(1, Math.min(99, price)),
                source: "kalshi",
                timestamp: Date.now(),
                confidence,
            };
        }
        catch (error) {
            console.error(`[Kalshi] Error fetching price for ${ticker}:`, error);
            throw error;
        }
    }
    /**
     * Get prices for multiple markets
     */
    async getPrices(tickers) {
        const prices = new Map();
        await Promise.all(tickers.map(async (ticker) => {
            try {
                const price = await this.getPrice(ticker);
                prices.set(ticker, price);
            }
            catch (error) {
                console.error(`[Kalshi] Failed to get price for ${ticker}`);
            }
        }));
        return prices;
    }
    // ============== Settlement ==============
    /**
     * Check if a market is settled and get the result
     */
    async getSettlementResult(ticker) {
        try {
            const market = await this.getMarket(ticker);
            if (market.status === "settled" && market.result) {
                return {
                    ticker,
                    settled: true,
                    result: market.result === "yes" ? 100 : 0,
                    settledAt: Date.now(),
                    source: "kalshi",
                };
            }
            return {
                ticker,
                settled: false,
                source: "kalshi",
            };
        }
        catch (error) {
            console.error(`[Kalshi] Error checking settlement for ${ticker}:`, error);
            throw error;
        }
    }
    /**
     * Get all recently settled markets
     */
    async getSettledMarkets() {
        return this.getAllMarketsByStatus("settled");
    }
    /**
     * Check settlements for multiple markets
     */
    async checkSettlements(tickers) {
        const results = [];
        await Promise.all(tickers.map(async (ticker) => {
            try {
                const result = await this.getSettlementResult(ticker);
                results.push(result);
            }
            catch (error) {
                console.error(`[Kalshi] Failed to check settlement for ${ticker}`);
            }
        }));
        return results;
    }
    // ============== Trades & History ==============
    /**
     * Get recent trades for a market
     */
    async getTrades(ticker, limit = 100) {
        const response = await this.client.get(`/markets/${ticker}/trades`, {
            params: { limit },
        });
        return response.data.trades;
    }
    /**
     * Get candlestick data for a market
     */
    async getCandlesticks(ticker, period = "1h", limit = 100) {
        const response = await this.client.get(`/markets/${ticker}/candlesticks`, {
            params: { period, limit },
        });
        return response.data.candlesticks;
    }
    // ============== WebSocket ==============
    /**
     * Connect to WebSocket for real-time updates
     */
    connectWebSocket() {
        return new Promise((resolve, reject) => {
            try {
                this.ws = new ws_1.default(this.wsUrl);
                this.ws.on("open", () => {
                    console.log("[Kalshi] WebSocket connected");
                    resolve();
                });
                this.ws.on("message", (data) => {
                    try {
                        const message = JSON.parse(data.toString());
                        this.handleWsMessage(message);
                    }
                    catch (error) {
                        console.error("[Kalshi] Failed to parse WS message:", error);
                    }
                });
                this.ws.on("close", () => {
                    console.log("[Kalshi] WebSocket closed");
                });
                this.ws.on("error", (error) => {
                    console.error("[Kalshi] WebSocket error:", error);
                    reject(error);
                });
            }
            catch (error) {
                reject(error);
            }
        });
    }
    /**
     * Subscribe to ticker updates
     */
    subscribeToTicker(ticker, callback) {
        this.priceCallbacks.set(ticker, callback);
        if (this.ws && this.ws.readyState === ws_1.default.OPEN) {
            this.ws.send(JSON.stringify({
                id: Date.now(),
                cmd: "subscribe",
                params: {
                    channels: ["ticker"],
                    market_tickers: [ticker],
                },
            }));
        }
    }
    /**
     * Subscribe to orderbook updates
     */
    subscribeToOrderbook(ticker) {
        if (this.ws && this.ws.readyState === ws_1.default.OPEN) {
            this.ws.send(JSON.stringify({
                id: Date.now(),
                cmd: "subscribe",
                params: {
                    channels: ["orderbook_delta"],
                    market_tickers: [ticker],
                },
            }));
        }
    }
    /**
     * Close WebSocket connection
     */
    closeWebSocket() {
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
    }
    handleWsMessage(message) {
        if (message.type === "ticker" && message.msg?.market_ticker) {
            const ticker = message.msg.market_ticker;
            const callback = this.priceCallbacks.get(ticker);
            if (callback) {
                callback({
                    ticker,
                    price: message.msg.yes_bid || message.msg.last_price,
                    source: "kalshi",
                    timestamp: Date.now(),
                    confidence: "high",
                });
            }
        }
    }
    // ============== Market Categories ==============
    /**
     * Get markets by category
     */
    async getMarketsByCategory(category) {
        const allMarkets = await this.getAllMarketsByStatus("open");
        return allMarkets.filter((m) => m.category?.toLowerCase() === category.toLowerCase());
    }
    /**
     * Search markets by title
     */
    async searchMarkets(query) {
        const allMarkets = await this.getAllMarketsByStatus("open");
        const lowerQuery = query.toLowerCase();
        return allMarkets.filter((m) => m.title.toLowerCase().includes(lowerQuery) ||
            m.subtitle?.toLowerCase().includes(lowerQuery) ||
            m.ticker.toLowerCase().includes(lowerQuery));
    }
    // ============== Health Check ==============
    async healthCheck() {
        try {
            await this.client.get("/markets", { params: { limit: 1 } });
            return true;
        }
        catch {
            return false;
        }
    }
}
exports.KalshiClient = KalshiClient;
exports.default = KalshiClient;
//# sourceMappingURL=kalshi.js.map