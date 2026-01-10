"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MarketSyncService = void 0;
const web3_js_1 = require("@solana/web3.js");
const anchor_1 = require("@coral-xyz/anchor");
const types_1 = require("../types");
// Market category mapping
const CATEGORY_MAP = {
    politics: { election: {} },
    economics: { economics: {} },
    fed: { fedRates: {} },
    crypto: { crypto: {} },
    sports: { sports: {} },
    weather: { weather: {} },
    default: { custom: {} },
};
class MarketSyncService {
    constructor(connection, program, dflow, kalshi, config) {
        this.syncedMarkets = new Map();
        this.connection = connection;
        this.program = program;
        this.dflow = dflow;
        this.kalshi = kalshi;
        this.config = config;
    }
    /**
     * Sync markets from DFlow to on-chain program
     */
    async syncFromDFlow(filters) {
        console.log("[MarketSync] Fetching markets from DFlow...");
        const dflowMarkets = await this.dflow.getAllMarkets();
        const openMarkets = dflowMarkets.filter((m) => m.status === "open");
        console.log(`[MarketSync] Found ${openMarkets.length} open markets on DFlow`);
        const synced = [];
        for (const market of openMarkets) {
            try {
                const exists = await this.marketExistsOnChain(market.ticker);
                if (!exists) {
                    await this.createMarketOnChain(market);
                    synced.push(market.ticker);
                    console.log(`[MarketSync] Created market: ${market.ticker}`);
                }
            }
            catch (error) {
                console.error(`[MarketSync] Failed to sync ${market.ticker}:`, error);
            }
        }
        return synced;
    }
    /**
     * Sync markets from Kalshi (backup/additional source)
     */
    async syncFromKalshi(tickers) {
        console.log("[MarketSync] Fetching markets from Kalshi...");
        let kalshiMarkets;
        if (tickers) {
            kalshiMarkets = await Promise.all(tickers.map((t) => this.kalshi.getMarket(t)));
        }
        else {
            kalshiMarkets = await this.kalshi.getAllMarketsByStatus("open");
        }
        console.log(`[MarketSync] Found ${kalshiMarkets.length} markets on Kalshi`);
        const synced = [];
        for (const market of kalshiMarkets) {
            try {
                const exists = await this.marketExistsOnChain(market.ticker);
                if (!exists) {
                    await this.createMarketFromKalshi(market);
                    synced.push(market.ticker);
                    console.log(`[MarketSync] Created market: ${market.ticker}`);
                }
            }
            catch (error) {
                console.error(`[MarketSync] Failed to sync ${market.ticker}:`, error);
            }
        }
        return synced;
    }
    /**
     * Check if market exists on-chain
     */
    async marketExistsOnChain(marketId) {
        try {
            const markets = await this.getOnChainMarkets();
            return markets.some((m) => m.marketId === marketId);
        }
        catch {
            return false;
        }
    }
    /**
     * Get all markets from on-chain program
     */
    async getOnChainMarkets() {
        const accounts = await this.program.account.market.all();
        return accounts.map((acc) => ({
            publicKey: acc.publicKey,
            marketIndex: acc.account.marketIndex,
            marketId: acc.account.marketId,
            title: acc.account.title,
            status: this.parseMarketStatus(acc.account.status),
            markPrice: acc.account.markPrice.toNumber(),
            expiryTimestamp: acc.account.expiryTimestamp.toNumber(),
            isSettled: acc.account.isSettled,
            settlementPrice: acc.account.settlementPrice?.toNumber(),
        }));
    }
    /**
     * Get on-chain market by ticker
     */
    async getOnChainMarket(marketId) {
        const markets = await this.getOnChainMarkets();
        return markets.find((m) => m.marketId === marketId) || null;
    }
    /**
     * Create market on-chain from DFlow data
     */
    async createMarketOnChain(market) {
        const category = this.mapCategory(market.event_ticker);
        const expiryTimestamp = Math.floor(new Date(market.expiration_time).getTime() / 1000);
        const initialPrice = market.yes_price || 50;
        await this.createMarket({
            marketId: market.ticker,
            category,
            title: market.title,
            expiryTimestamp,
            initialPrice,
        });
    }
    /**
     * Create market on-chain from Kalshi data
     */
    async createMarketFromKalshi(market) {
        const category = this.mapCategory(market.category || market.series_ticker);
        const expiryTimestamp = Math.floor(new Date(market.expiration_time).getTime() / 1000);
        const initialPrice = market.yes_bid || market.last_price || 50;
        await this.createMarket({
            marketId: market.ticker,
            category,
            title: market.title,
            expiryTimestamp,
            initialPrice,
        });
    }
    /**
     * Create market on-chain
     */
    async createMarket(params) {
        // Get config PDA
        const [configPda] = web3_js_1.PublicKey.findProgramAddressSync([Buffer.from("global_config")], this.program.programId);
        // Get current market count
        const config = await this.program.account.globalConfig.fetch(configPda);
        const marketIndex = config.totalMarkets;
        // Derive market PDAs
        const indexBuffer = Buffer.alloc(4);
        indexBuffer.writeUInt32LE(marketIndex);
        const [marketPda] = web3_js_1.PublicKey.findProgramAddressSync([Buffer.from("market"), indexBuffer], this.program.programId);
        const [marketVaultPda] = web3_js_1.PublicKey.findProgramAddressSync([Buffer.from("market_vault"), indexBuffer], this.program.programId);
        // Create market transaction
        await this.program.methods
            .createMarket({
            marketId: params.marketId,
            category: params.category,
            title: params.title.slice(0, 64), // Truncate if too long
            expiryTimestamp: new anchor_1.BN(params.expiryTimestamp),
            settlementDelay: new anchor_1.BN(this.config.settlementDelay),
            maxLeverageOverride: null,
            maxPositionSize: this.config.maxPositionSize,
            maxOpenInterest: this.config.maxOpenInterest,
            initialPrice: new anchor_1.BN(params.initialPrice),
        })
            .accounts({
            authority: this.config.authority.publicKey,
            config: configPda,
            market: marketPda,
            marketVault: marketVaultPda,
            collateralMint: config.collateralMint,
            systemProgram: web3_js_1.PublicKey.default,
            tokenProgram: new web3_js_1.PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
            rent: new web3_js_1.PublicKey("SysvarRent111111111111111111111111111111111"),
        })
            .signers([this.config.authority])
            .rpc();
    }
    /**
     * Map external category to on-chain category enum
     */
    mapCategory(categoryOrTicker) {
        const lower = categoryOrTicker.toLowerCase();
        if (lower.includes("fed") || lower.includes("fomc") || lower.includes("rate")) {
            return CATEGORY_MAP.fed;
        }
        if (lower.includes("election") ||
            lower.includes("president") ||
            lower.includes("vote")) {
            return CATEGORY_MAP.politics;
        }
        if (lower.includes("btc") ||
            lower.includes("eth") ||
            lower.includes("crypto") ||
            lower.includes("bitcoin")) {
            return CATEGORY_MAP.crypto;
        }
        if (lower.includes("gdp") || lower.includes("inflation") || lower.includes("cpi")) {
            return CATEGORY_MAP.economics;
        }
        if (lower.includes("nfl") ||
            lower.includes("nba") ||
            lower.includes("sport") ||
            lower.includes("game")) {
            return CATEGORY_MAP.sports;
        }
        if (lower.includes("weather") || lower.includes("temperature")) {
            return CATEGORY_MAP.weather;
        }
        return CATEGORY_MAP.default;
    }
    /**
     * Parse market status from on-chain data
     */
    parseMarketStatus(status) {
        if (status.active)
            return types_1.MarketStatus.Active;
        if (status.paused)
            return types_1.MarketStatus.Paused;
        if (status.expired)
            return types_1.MarketStatus.Expired;
        if (status.settling)
            return types_1.MarketStatus.Settling;
        if (status.settled)
            return types_1.MarketStatus.Settled;
        return types_1.MarketStatus.Initializing;
    }
    /**
     * Get markets that need price updates
     */
    async getActiveMarkets() {
        const markets = await this.getOnChainMarkets();
        return markets.filter((m) => m.status === types_1.MarketStatus.Active && !m.isSettled);
    }
    /**
     * Get markets that are past expiry and need settlement check
     */
    async getExpiredMarkets() {
        const markets = await this.getOnChainMarkets();
        const now = Math.floor(Date.now() / 1000);
        return markets.filter((m) => !m.isSettled &&
            m.expiryTimestamp < now &&
            (m.status === types_1.MarketStatus.Active || m.status === types_1.MarketStatus.Expired));
    }
}
exports.MarketSyncService = MarketSyncService;
exports.default = MarketSyncService;
//# sourceMappingURL=market-sync.js.map