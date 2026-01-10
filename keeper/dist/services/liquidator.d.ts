import { Connection, PublicKey, Keypair } from "@solana/web3.js";
import { Program } from "@coral-xyz/anchor";
import { PriceOracle } from "./price-oracle";
import { MarketSyncService } from "./market-sync";
import { OnChainPosition, LiquidationCandidate } from "../types";
type IntervalId = ReturnType<typeof setInterval>;
export interface LiquidatorConfig {
    programId: PublicKey;
    liquidatorKeypair: Keypair;
    liquidatorCollateralAccount: PublicKey;
    minProfitThreshold: number;
    maxPositionsPerScan: number;
    dryRun: boolean;
}
export declare class LiquidatorService {
    private connection;
    private program;
    private priceOracle;
    private marketSync;
    private config;
    private liquidationQueue;
    private totalLiquidations;
    private totalProfit;
    constructor(connection: Connection, program: Program<any>, priceOracle: PriceOracle, marketSync: MarketSyncService, config: LiquidatorConfig);
    /**
     * Scan all positions for liquidation candidates
     */
    scanForLiquidations(): Promise<LiquidationCandidate[]>;
    /**
     * Get all positions for a specific market
     */
    getPositionsForMarket(marketPubkey: PublicKey): Promise<OnChainPosition[]>;
    /**
     * Check if a position is liquidatable
     */
    checkLiquidation(position: OnChainPosition, currentPrice: number): LiquidationCandidate;
    /**
     * Calculate PnL for a position
     */
    calculatePnL(position: OnChainPosition, currentPrice: number): number;
    /**
     * Execute liquidation for a position
     */
    liquidate(candidate: LiquidationCandidate): Promise<string | null>;
    /**
     * Process all pending liquidations
     */
    processLiquidationQueue(): Promise<number>;
    /**
     * Scan and liquidate in one call
     */
    scanAndLiquidate(): Promise<{
        scanned: number;
        liquidated: number;
    }>;
    /**
     * Start liquidation monitoring loop
     */
    startMonitoring(intervalMs: number): IntervalId;
    /**
     * Get liquidation statistics
     */
    getStats(): {
        totalLiquidations: number;
        totalProfit: number;
        queueLength: number;
    };
    /**
     * Check if a specific position is liquidatable
     */
    isPositionLiquidatable(positionPubkey: PublicKey): Promise<boolean>;
}
export default LiquidatorService;
//# sourceMappingURL=liquidator.d.ts.map