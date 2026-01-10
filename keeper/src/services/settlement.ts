import { Connection, PublicKey, Keypair } from "@solana/web3.js";
import { Program, BN } from "@coral-xyz/anchor";
import { DFlowClient } from "../api/dflow";
import { KalshiClient } from "../api/kalshi";
import { MarketSyncService } from "./market-sync";
import { OnChainMarket, SettlementResult, MarketStatus } from "../types";

type IntervalId = ReturnType<typeof setInterval>;

export interface SettlementConfig {
  programId: PublicKey;
  authority: Keypair;
  requireBothSources: boolean; // Require both DFlow and Kalshi to agree
  maxSettlementRetries: number;
}

export class SettlementService {
  private connection: Connection;
  private program: Program<any>;
  private dflow: DFlowClient;
  private kalshi: KalshiClient;
  private marketSync: MarketSyncService;
  private config: SettlementConfig;
  private pendingSettlements: Map<string, SettlementResult> = new Map();

  constructor(
    connection: Connection,
    program: Program<any>,
    dflow: DFlowClient,
    kalshi: KalshiClient,
    marketSync: MarketSyncService,
    config: SettlementConfig
  ) {
    this.connection = connection;
    this.program = program;
    this.dflow = dflow;
    this.kalshi = kalshi;
    this.marketSync = marketSync;
    this.config = config;
  }

  /**
   * Check for settlements and process them
   */
  async checkAndProcessSettlements(): Promise<string[]> {
    console.log("[Settlement] Checking for settlements...");

    // Get expired markets that need settlement
    const expiredMarkets = await this.marketSync.getExpiredMarkets();
    console.log(`[Settlement] Found ${expiredMarkets.length} expired markets`);

    const settled: string[] = [];

    for (const market of expiredMarkets) {
      try {
        const result = await this.checkSettlement(market.marketId);

        if (result.settled && result.result !== undefined) {
          console.log(
            `[Settlement] Market ${market.marketId} settled: ${
              result.result === 100 ? "YES" : "NO"
            }`
          );

          await this.settleMarketOnChain(market, result.result);
          settled.push(market.marketId);
        }
      } catch (error) {
        console.error(
          `[Settlement] Error checking settlement for ${market.marketId}:`,
          error
        );
      }
    }

    return settled;
  }

  /**
   * Check settlement status from both sources
   */
  async checkSettlement(marketId: string): Promise<SettlementResult> {
    // Check if already pending
    const pending = this.pendingSettlements.get(marketId);
    if (pending && pending.settled) {
      return pending;
    }

    // Try to get settlement from both sources
    const [dflowResult, kalshiResult] = await Promise.allSettled([
      this.checkDFlowSettlement(marketId),
      this.kalshi.getSettlementResult(marketId),
    ]);

    const dflowSettlement =
      dflowResult.status === "fulfilled" ? dflowResult.value : null;
    const kalshiSettlement =
      kalshiResult.status === "fulfilled" ? kalshiResult.value : null;

    // If requiring both sources, verify they agree
    if (this.config.requireBothSources) {
      if (
        dflowSettlement?.settled &&
        kalshiSettlement?.settled &&
        dflowSettlement.result === kalshiSettlement.result
      ) {
        const result: SettlementResult = {
          ticker: marketId,
          settled: true,
          result: dflowSettlement.result,
          settledAt: Date.now(),
          source: "dflow", // Combined verification
        };
        this.pendingSettlements.set(marketId, result);
        return result;
      }

      // Sources disagree or one missing
      if (
        dflowSettlement?.settled &&
        kalshiSettlement?.settled &&
        dflowSettlement.result !== kalshiSettlement.result
      ) {
        console.error(
          `[Settlement] CRITICAL: Sources disagree on ${marketId}! DFlow=${dflowSettlement.result}, Kalshi=${kalshiSettlement.result}`
        );
        // Don't settle - require manual intervention
        return { ticker: marketId, settled: false, source: "dflow" };
      }
    }

    // Use whichever source has settlement
    if (dflowSettlement?.settled) {
      this.pendingSettlements.set(marketId, dflowSettlement);
      return dflowSettlement;
    }

    if (kalshiSettlement?.settled) {
      this.pendingSettlements.set(marketId, kalshiSettlement);
      return kalshiSettlement;
    }

    return { ticker: marketId, settled: false, source: "kalshi" };
  }

  /**
   * Check DFlow for settlement
   */
  private async checkDFlowSettlement(
    marketId: string
  ): Promise<SettlementResult> {
    try {
      const market = await this.dflow.getMarket(marketId);

      if (market.status === "settled" && market.result) {
        return {
          ticker: marketId,
          settled: true,
          result: market.result === "yes" ? 100 : 0,
          settledAt: Date.now(),
          source: "dflow",
        };
      }

      return { ticker: marketId, settled: false, source: "dflow" };
    } catch (error) {
      console.error(`[Settlement] DFlow check failed for ${marketId}:`, error);
      throw error;
    }
  }

  /**
   * Settle market on-chain
   */
  async settleMarketOnChain(
    market: OnChainMarket,
    settlementPrice: 0 | 100
  ): Promise<string> {
    console.log(
      `[Settlement] Settling ${market.marketId} on-chain with price ${settlementPrice}`
    );

    // Get config PDA
    const [configPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("global_config")],
      this.program.programId
    );

    // Get insurance fund PDA
    const [insuranceFundPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("insurance_fund")],
      this.program.programId
    );

    // Execute settlement
    const tx = await (this.program.methods as any)
      .settleMarket(new BN(settlementPrice))
      .accounts({
        authority: this.config.authority.publicKey,
        config: configPda,
        market: market.publicKey,
        insuranceFund: insuranceFundPda,
      })
      .signers([this.config.authority])
      .rpc();

    console.log(`[Settlement] Market ${market.marketId} settled. TX: ${tx}`);

    // Remove from pending
    this.pendingSettlements.delete(market.marketId);

    return tx;
  }

  /**
   * Get all pending settlements
   */
  getPendingSettlements(): SettlementResult[] {
    return Array.from(this.pendingSettlements.values());
  }

  /**
   * Force check settlement for specific market
   */
  async forceCheckSettlement(marketId: string): Promise<SettlementResult> {
    // Clear cache
    this.pendingSettlements.delete(marketId);
    return this.checkSettlement(marketId);
  }

  /**
   * Start settlement monitoring loop
   */
  startMonitoring(intervalMs: number): IntervalId {
    console.log(
      `[Settlement] Starting settlement monitoring every ${intervalMs}ms`
    );

    return setInterval(async () => {
      try {
        const settled = await this.checkAndProcessSettlements();
        if (settled.length > 0) {
          console.log(`[Settlement] Settled ${settled.length} markets`);
        }
      } catch (error) {
        console.error("[Settlement] Monitoring error:", error);
      }
    }, intervalMs);
  }

  /**
   * Get settlement history
   */
  async getSettlementHistory(): Promise<OnChainMarket[]> {
    const markets = await this.marketSync.getOnChainMarkets();
    return markets.filter((m) => m.isSettled);
  }

  /**
   * Verify settlement matches external sources
   */
  async verifySettlement(marketId: string): Promise<{
    valid: boolean;
    onChain: number | undefined;
    dflow: number | undefined;
    kalshi: number | undefined;
  }> {
    const onChainMarket = await this.marketSync.getOnChainMarket(marketId);
    const [dflowResult, kalshiResult] = await Promise.allSettled([
      this.checkDFlowSettlement(marketId),
      this.kalshi.getSettlementResult(marketId),
    ]);

    const onChain = onChainMarket?.settlementPrice;
    const dflow =
      dflowResult.status === "fulfilled" ? dflowResult.value.result : undefined;
    const kalshi =
      kalshiResult.status === "fulfilled"
        ? kalshiResult.value.result
        : undefined;

    const valid =
      onChain !== undefined &&
      ((dflow !== undefined && onChain === dflow) ||
        (kalshi !== undefined && onChain === kalshi));

    return { valid, onChain, dflow, kalshi };
  }
}

export default SettlementService;
