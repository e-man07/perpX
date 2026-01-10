"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DFlowClient = void 0;
const axios_1 = __importDefault(require("axios"));
const ws_1 = __importDefault(require("ws"));
class DFlowClient {
    constructor(baseUrl, apiKey, wsUrl) {
        this.ws = null;
        this.priceCallbacks = new Map();
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.client = axios_1.default.create({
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
    async getEvents(params) {
        const queryParams = {
            withNestedMarkets: params?.withNestedMarkets ?? true,
            limit: params?.limit ?? 100,
        };
        if (params?.status)
            queryParams.status = params.status;
        if (params?.cursor)
            queryParams.cursor = params.cursor;
        const response = await this.client.get("/api/v1/events", { params: queryParams });
        return response.data;
    }
    /**
     * Get all available markets with pagination
     */
    async getMarkets(cursor, limit = 100) {
        const params = { limit };
        if (cursor)
            params.cursor = cursor;
        const response = await this.client.get("/api/v1/markets", { params });
        return response.data;
    }
    /**
     * Get all markets (handles pagination automatically)
     * Uses events endpoint with nested markets for better data
     */
    async getAllMarkets() {
        const allMarkets = [];
        let cursor;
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
    async getMarket(ticker) {
        const response = await this.client.get(`/api/v1/market/${ticker}`);
        return response.data.market || response.data;
    }
    /**
     * Get market by mint address
     */
    async getMarketByMint(mintAddress) {
        const response = await this.client.get(`/api/v1/market/by-mint/${mintAddress}`);
        return response.data.market || response.data;
    }
    /**
     * Get markets by status
     */
    async getMarketsByStatus(status) {
        const allMarkets = await this.getAllMarkets();
        return allMarkets.filter((m) => m.status === status);
    }
    // ============== Orderbook & Prices ==============
    /**
     * Get orderbook for a market
     */
    async getOrderbook(ticker) {
        const response = await this.client.get(`/api/v1/orderbook/${ticker}`);
        return response.data;
    }
    /**
     * Get current price for a market (mid-price from orderbook)
     */
    async getPrice(ticker) {
        try {
            const orderbook = await this.getOrderbook(ticker);
            // Calculate mid-price
            let price;
            let confidence;
            if (orderbook.yes_bids.length > 0 && orderbook.no_bids.length > 0) {
                // Best bid for YES + (100 - best bid for NO) / 2
                const yesBest = orderbook.yes_bids[0].price;
                const noBest = orderbook.no_bids[0].price;
                const impliedAsk = 100 - noBest;
                price = Math.round((yesBest + impliedAsk) / 2);
                confidence = "high";
            }
            else if (orderbook.mid_price) {
                price = Math.round(orderbook.mid_price);
                confidence = "medium";
            }
            else {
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
        }
        catch (error) {
            console.error(`[DFlow] Error fetching price for ${ticker}:`, error);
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
                console.error(`[DFlow] Failed to get price for ${ticker}`);
            }
        }));
        return prices;
    }
    // ============== Token Mints ==============
    /**
     * Get SPL token mint addresses for a market's outcomes
     */
    async getOutcomeMints(ticker) {
        const response = await this.client.get("/api/v1/outcome_mints", {
            params: { ticker },
        });
        return response.data;
    }
    // ============== WebSocket ==============
    /**
     * Connect to WebSocket for real-time price updates
     */
    connectWebSocket() {
        return new Promise((resolve, reject) => {
            try {
                this.ws = new ws_1.default(this.wsUrl);
                this.ws.on("open", () => {
                    console.log("[DFlow] WebSocket connected");
                    this.reconnectAttempts = 0;
                    resolve();
                });
                this.ws.on("message", (data) => {
                    try {
                        const message = JSON.parse(data.toString());
                        this.handleWsMessage(message);
                    }
                    catch (error) {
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
            }
            catch (error) {
                reject(error);
            }
        });
    }
    /**
     * Subscribe to price updates for a market
     */
    subscribeToPrice(ticker, callback) {
        this.priceCallbacks.set(ticker, callback);
        if (this.ws && this.ws.readyState === ws_1.default.OPEN) {
            this.ws.send(JSON.stringify({
                type: "subscribe",
                channel: "prices",
                ticker,
            }));
        }
    }
    /**
     * Unsubscribe from price updates
     */
    unsubscribeFromPrice(ticker) {
        this.priceCallbacks.delete(ticker);
        if (this.ws && this.ws.readyState === ws_1.default.OPEN) {
            this.ws.send(JSON.stringify({
                type: "unsubscribe",
                channel: "prices",
                ticker,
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
    handleReconnect() {
        if (this.reconnectAttempts < this.maxReconnectAttempts) {
            this.reconnectAttempts++;
            const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
            console.log(`[DFlow] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);
            setTimeout(() => this.connectWebSocket(), delay);
        }
        else {
            console.error("[DFlow] Max reconnection attempts reached");
        }
    }
    // ============== Health Check ==============
    async healthCheck() {
        try {
            await this.client.get("/api/v1/markets", { params: { limit: 1 } });
            return true;
        }
        catch {
            return false;
        }
    }
}
exports.DFlowClient = DFlowClient;
exports.default = DFlowClient;
//# sourceMappingURL=dflow.js.map