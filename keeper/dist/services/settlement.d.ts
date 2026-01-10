import { Connection, PublicKey, Keypair } from "@solana/web3.js";
import { Program } from "@coral-xyz/anchor";
import { DFlowClient } from "../api/dflow";
import { KalshiClient } from "../api/kalshi";
import { MarketSyncService } from "./market-sync";
import { OnChainMarket, SettlementResult } from "../types";
type IntervalId = ReturnType<typeof setInterval>;
export interface SettlementConfig {
    programId: PublicKey;
    authority: Keypair;
    requireBothSources: boolean;
    maxSettlementRetries: number;
}
export declare class SettlementService {
    private connection;
    private program;
    private dflow;
    private kalshi;
    private marketSync;
    private config;
    private pendingSettlements;
    constructor(connection: Connection, program: Program<any>, dflow: DFlowClient, kalshi: KalshiClient, marketSync: MarketSyncService, config: SettlementConfig);
    /**
     * Check for settlements and process them
     */
    checkAndProcessSettlements(): Promise<string[]>;
    /**
     * Check settlement status from both sources
     */
    checkSettlement(marketId: string): Promise<SettlementResult>;
    /**
     * Check DFlow for settlement
     */
    private checkDFlowSettlement;
    /**
     * Settle market on-chain
     */
    settleMarketOnChain(market: OnChainMarket, settlementPrice: 0 | 100): Promise<string>;
    /**
     * Get all pending settlements
     */
    getPendingSettlements(): SettlementResult[];
    /**
     * Force check settlement for specific market
     */
    forceCheckSettlement(marketId: string): Promise<SettlementResult>;
    /**
     * Start settlement monitoring loop
     */
    startMonitoring(intervalMs: number): IntervalId;
    /**
     * Get settlement history
     */
    getSettlementHistory(): Promise<OnChainMarket[]>;
    /**
     * Verify settlement matches external sources
     */
    verifySettlement(marketId: string): Promise<{
        valid: boolean;
        onChain: number | undefined;
        dflow: number | undefined;
        kalshi: number | undefined;
    }>;
}
export default SettlementService;
//# sourceMappingURL=settlement.d.ts.map