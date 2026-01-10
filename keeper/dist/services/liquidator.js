"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LiquidatorService = void 0;
const web3_js_1 = require("@solana/web3.js");
const spl_token_1 = require("@solana/spl-token");
class LiquidatorService {
    constructor(connection, program, priceOracle, marketSync, config) {
        this.liquidationQueue = [];
        this.totalLiquidations = 0;
        this.totalProfit = 0;
        this.connection = connection;
        this.program = program;
        this.priceOracle = priceOracle;
        this.marketSync = marketSync;
        this.config = config;
    }
    /**
     * Scan all positions for liquidation candidates
     */
    async scanForLiquidations() {
        console.log("[Liquidator] Scanning for liquidation candidates...");
        const candidates = [];
        // Get all active markets
        const activeMarkets = await this.marketSync.getActiveMarkets();
        for (const market of activeMarkets) {
            try {
                // Get current price
                const price = await this.priceOracle.getPriceWithCache(market.marketId);
                // Get all positions for this market
                const positions = await this.getPositionsForMarket(market.publicKey);
                for (const position of positions) {
                    const candidate = this.checkLiquidation(position, price.price);
                    if (candidate.isLiquidatable) {
                        candidates.push(candidate);
                    }
                }
            }
            catch (error) {
                console.error(`[Liquidator] Error scanning market ${market.marketId}:`, error);
            }
        }
        console.log(`[Liquidator] Found ${candidates.length} liquidatable positions`);
        this.liquidationQueue = candidates;
        return candidates;
    }
    /**
     * Get all positions for a specific market
     */
    async getPositionsForMarket(marketPubkey) {
        const accounts = await this.program.account.position.all([
            {
                memcmp: {
                    offset: 8 + 32, // Skip discriminator + owner pubkey
                    bytes: marketPubkey.toBase58(),
                },
            },
        ]);
        return accounts
            .filter((acc) => acc.account.size.toNumber() > 0) // Only open positions
            .map((acc) => ({
            publicKey: acc.publicKey,
            owner: acc.account.owner,
            market: acc.account.market,
            side: acc.account.side.long ? "long" : "short",
            size: acc.account.size.toNumber(),
            entryPrice: acc.account.entryPrice.toNumber(),
            collateral: acc.account.collateral.toNumber(),
            liquidationPrice: acc.account.liquidationPrice.toNumber(),
            leverage: acc.account.leverage,
        }));
    }
    /**
     * Check if a position is liquidatable
     */
    checkLiquidation(position, currentPrice) {
        // Calculate margin ratio
        const pnl = this.calculatePnL(position, currentPrice);
        const equity = position.collateral + pnl;
        const notional = (position.size * currentPrice) / 100;
        const marginRatio = notional > 0 ? (equity / notional) * 10000 : 10000;
        // Check if price crossed liquidation price
        let isLiquidatable = false;
        if (position.side === "long") {
            isLiquidatable = currentPrice <= position.liquidationPrice;
        }
        else {
            isLiquidatable = currentPrice >= position.liquidationPrice;
        }
        // Also check if margin ratio is below maintenance (125 bps = 1.25%)
        if (marginRatio < 125) {
            isLiquidatable = true;
        }
        return {
            position,
            currentPrice,
            marginRatio,
            isLiquidatable,
        };
    }
    /**
     * Calculate PnL for a position
     */
    calculatePnL(position, currentPrice) {
        const priceDiff = currentPrice - position.entryPrice;
        const rawPnl = (priceDiff * position.size) / 100; // Convert cents to dollars
        // In USDC base units (6 decimals)
        const pnlUsdc = rawPnl * 1000000;
        return position.side === "long" ? pnlUsdc : -pnlUsdc;
    }
    /**
     * Execute liquidation for a position
     */
    async liquidate(candidate) {
        const { position, currentPrice, marginRatio } = candidate;
        console.log(`[Liquidator] Liquidating position: owner=${position.owner.toBase58().slice(0, 8)}..., ` +
            `side=${position.side}, size=${position.size}, margin_ratio=${marginRatio.toFixed(0)}bps`);
        if (this.config.dryRun) {
            console.log("[Liquidator] DRY RUN - skipping actual liquidation");
            return null;
        }
        try {
            // Get required PDAs
            const [configPda] = web3_js_1.PublicKey.findProgramAddressSync([Buffer.from("global_config")], this.program.programId);
            const [insuranceFundPda] = web3_js_1.PublicKey.findProgramAddressSync([Buffer.from("insurance_fund")], this.program.programId);
            const [insuranceVaultPda] = web3_js_1.PublicKey.findProgramAddressSync([Buffer.from("insurance_vault")], this.program.programId);
            // Get market account to find vault
            const market = await this.program.account.market.fetch(position.market);
            const marketIndex = market.marketIndex;
            const indexBuffer = Buffer.alloc(4);
            indexBuffer.writeUInt32LE(marketIndex);
            const [marketVaultPda] = web3_js_1.PublicKey.findProgramAddressSync([Buffer.from("market_vault"), indexBuffer], this.program.programId);
            // Execute liquidation
            const tx = await this.program.methods
                .liquidate()
                .accounts({
                liquidator: this.config.liquidatorKeypair.publicKey,
                config: configPda,
                market: position.market,
                position: position.publicKey,
                positionOwner: position.owner,
                marketVault: marketVaultPda,
                liquidatorCollateral: this.config.liquidatorCollateralAccount,
                insuranceFund: insuranceFundPda,
                insuranceVault: insuranceVaultPda,
                tokenProgram: spl_token_1.TOKEN_PROGRAM_ID,
            })
                .signers([this.config.liquidatorKeypair])
                .rpc();
            console.log(`[Liquidator] Liquidation successful! TX: ${tx}`);
            this.totalLiquidations++;
            return tx;
        }
        catch (error) {
            console.error("[Liquidator] Liquidation failed:", error);
            return null;
        }
    }
    /**
     * Process all pending liquidations
     */
    async processLiquidationQueue() {
        let successful = 0;
        // Sort by margin ratio (lowest first - most urgent)
        const sorted = [...this.liquidationQueue].sort((a, b) => a.marginRatio - b.marginRatio);
        for (const candidate of sorted.slice(0, this.config.maxPositionsPerScan)) {
            const tx = await this.liquidate(candidate);
            if (tx) {
                successful++;
            }
        }
        // Clear processed from queue
        this.liquidationQueue = [];
        return successful;
    }
    /**
     * Scan and liquidate in one call
     */
    async scanAndLiquidate() {
        const candidates = await this.scanForLiquidations();
        const liquidated = await this.processLiquidationQueue();
        return {
            scanned: candidates.length,
            liquidated,
        };
    }
    /**
     * Start liquidation monitoring loop
     */
    startMonitoring(intervalMs) {
        console.log(`[Liquidator] Starting liquidation monitoring every ${intervalMs}ms`);
        return setInterval(async () => {
            try {
                const result = await this.scanAndLiquidate();
                if (result.liquidated > 0) {
                    console.log(`[Liquidator] Processed ${result.liquidated}/${result.scanned} liquidations`);
                }
            }
            catch (error) {
                console.error("[Liquidator] Monitoring error:", error);
            }
        }, intervalMs);
    }
    /**
     * Get liquidation statistics
     */
    getStats() {
        return {
            totalLiquidations: this.totalLiquidations,
            totalProfit: this.totalProfit,
            queueLength: this.liquidationQueue.length,
        };
    }
    /**
     * Check if a specific position is liquidatable
     */
    async isPositionLiquidatable(positionPubkey) {
        try {
            const position = await this.program.account.position.fetch(positionPubkey);
            const market = await this.program.account.market.fetch(position.market);
            const onChainMarket = await this.marketSync.getOnChainMarket(market.marketId);
            if (!onChainMarket)
                return false;
            const price = await this.priceOracle.getPriceWithCache(market.marketId);
            const positionData = {
                publicKey: positionPubkey,
                owner: position.owner,
                market: position.market,
                side: position.side.long ? "long" : "short",
                size: position.size.toNumber(),
                entryPrice: position.entryPrice.toNumber(),
                collateral: position.collateral.toNumber(),
                liquidationPrice: position.liquidationPrice.toNumber(),
                leverage: position.leverage,
            };
            const candidate = this.checkLiquidation(positionData, price.price);
            return candidate.isLiquidatable;
        }
        catch {
            return false;
        }
    }
}
exports.LiquidatorService = LiquidatorService;
exports.default = LiquidatorService;
//# sourceMappingURL=liquidator.js.map