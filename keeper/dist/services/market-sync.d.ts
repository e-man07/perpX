import { Connection, PublicKey, Keypair } from "@solana/web3.js";
import { Program, BN } from "@coral-xyz/anchor";
import { DFlowClient } from "../api/dflow";
import { KalshiClient } from "../api/kalshi";
import { OnChainMarket } from "../types";
export interface MarketSyncConfig {
    programId: PublicKey;
    authority: Keypair;
    maxPositionSize: BN;
    maxOpenInterest: BN;
    settlementDelay: number;
}
export declare class MarketSyncService {
    private connection;
    private program;
    private dflow;
    private kalshi;
    private config;
    private syncedMarkets;
    constructor(connection: Connection, program: Program<any>, dflow: DFlowClient, kalshi: KalshiClient, config: MarketSyncConfig);
    /**
     * Sync markets from DFlow to on-chain program
     */
    syncFromDFlow(filters?: {
        status?: "open";
    }): Promise<string[]>;
    /**
     * Sync markets from Kalshi (backup/additional source)
     */
    syncFromKalshi(tickers?: string[]): Promise<string[]>;
    /**
     * Check if market exists on-chain
     */
    marketExistsOnChain(marketId: string): Promise<boolean>;
    /**
     * Get all markets from on-chain program
     */
    getOnChainMarkets(): Promise<OnChainMarket[]>;
    /**
     * Get on-chain market by ticker
     */
    getOnChainMarket(marketId: string): Promise<OnChainMarket | null>;
    /**
     * Create market on-chain from DFlow data
     */
    private createMarketOnChain;
    /**
     * Create market on-chain from Kalshi data
     */
    private createMarketFromKalshi;
    /**
     * Create market on-chain
     */
    private createMarket;
    /**
     * Map external category to on-chain category enum
     */
    private mapCategory;
    /**
     * Parse market status from on-chain data
     */
    private parseMarketStatus;
    /**
     * Get markets that need price updates
     */
    getActiveMarkets(): Promise<OnChainMarket[]>;
    /**
     * Get markets that are past expiry and need settlement check
     */
    getExpiredMarkets(): Promise<OnChainMarket[]>;
}
export default MarketSyncService;
//# sourceMappingURL=market-sync.d.ts.map