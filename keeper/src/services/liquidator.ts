import { Connection, PublicKey, Keypair } from "@solana/web3.js";
import { Program, BN } from "@coral-xyz/anchor";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddress } from "@solana/spl-token";
import { PriceOracle } from "./price-oracle";
import { MarketSyncService } from "./market-sync";
import { OnChainPosition, LiquidationCandidate, OnChainMarket } from "../types";

type IntervalId = ReturnType<typeof setInterval>;

export interface LiquidatorConfig {
  programId: PublicKey;
  liquidatorKeypair: Keypair;
  liquidatorCollateralAccount: PublicKey;
  minProfitThreshold: number; // Minimum profit in USDC to execute liquidation
  maxPositionsPerScan: number;
  dryRun: boolean; // If true, don't execute liquidations, just log
}

export class LiquidatorService {
  private connection: Connection;
  private program: Program<any>;
  private priceOracle: PriceOracle;
  private marketSync: MarketSyncService;
  private config: LiquidatorConfig;
  private liquidationQueue: LiquidationCandidate[] = [];
  private totalLiquidations = 0;
  private totalProfit = 0;

  constructor(
    connection: Connection,
    program: Program<any>,
    priceOracle: PriceOracle,
    marketSync: MarketSyncService,
    config: LiquidatorConfig
  ) {
    this.connection = connection;
    this.program = program;
    this.priceOracle = priceOracle;
    this.marketSync = marketSync;
    this.config = config;
  }

  /**
   * Scan all positions for liquidation candidates
   */
  async scanForLiquidations(): Promise<LiquidationCandidate[]> {
    console.log("[Liquidator] Scanning for liquidation candidates...");

    const candidates: LiquidationCandidate[] = [];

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
      } catch (error) {
        console.error(
          `[Liquidator] Error scanning market ${market.marketId}:`,
          error
        );
      }
    }

    console.log(`[Liquidator] Found ${candidates.length} liquidatable positions`);
    this.liquidationQueue = candidates;

    return candidates;
  }

  /**
   * Get all positions for a specific market
   */
  async getPositionsForMarket(marketPubkey: PublicKey): Promise<OnChainPosition[]> {
    const accounts = await (this.program.account as any).position.all([
      {
        memcmp: {
          offset: 8 + 32, // Skip discriminator + owner pubkey
          bytes: marketPubkey.toBase58(),
        },
      },
    ]);

    return accounts
      .filter((acc: any) => acc.account.size.toNumber() > 0) // Only open positions
      .map((acc: any) => ({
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
  checkLiquidation(
    position: OnChainPosition,
    currentPrice: number
  ): LiquidationCandidate {
    // Calculate margin ratio
    const pnl = this.calculatePnL(position, currentPrice);
    const equity = position.collateral + pnl;
    const notional = (position.size * currentPrice) / 100;
    const marginRatio = notional > 0 ? (equity / notional) * 10000 : 10000;

    // Check if price crossed liquidation price
    let isLiquidatable = false;
    if (position.side === "long") {
      isLiquidatable = currentPrice <= position.liquidationPrice;
    } else {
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
  calculatePnL(position: OnChainPosition, currentPrice: number): number {
    const priceDiff = currentPrice - position.entryPrice;
    const rawPnl = (priceDiff * position.size) / 100; // Convert cents to dollars

    // In USDC base units (6 decimals)
    const pnlUsdc = rawPnl * 1_000_000;

    return position.side === "long" ? pnlUsdc : -pnlUsdc;
  }

  /**
   * Execute liquidation for a position
   */
  async liquidate(candidate: LiquidationCandidate): Promise<string | null> {
    const { position, currentPrice, marginRatio } = candidate;

    console.log(
      `[Liquidator] Liquidating position: owner=${position.owner.toBase58().slice(0, 8)}..., ` +
        `side=${position.side}, size=${position.size}, margin_ratio=${marginRatio.toFixed(0)}bps`
    );

    if (this.config.dryRun) {
      console.log("[Liquidator] DRY RUN - skipping actual liquidation");
      return null;
    }

    try {
      // Get required PDAs
      const [configPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("global_config")],
        this.program.programId
      );

      const [insuranceFundPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("insurance_fund")],
        this.program.programId
      );

      const [insuranceVaultPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("insurance_vault")],
        this.program.programId
      );

      // Get market account to find vault
      const market = await (this.program.account as any).market.fetch(position.market);
      const marketIndex = market.marketIndex;

      const indexBuffer = Buffer.alloc(4);
      indexBuffer.writeUInt32LE(marketIndex);

      const [marketVaultPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("market_vault"), indexBuffer],
        this.program.programId
      );

      // Execute liquidation
      const tx = await (this.program.methods as any)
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
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([this.config.liquidatorKeypair])
        .rpc();

      console.log(`[Liquidator] Liquidation successful! TX: ${tx}`);

      this.totalLiquidations++;

      return tx;
    } catch (error) {
      console.error("[Liquidator] Liquidation failed:", error);
      return null;
    }
  }

  /**
   * Process all pending liquidations
   */
  async processLiquidationQueue(): Promise<number> {
    let successful = 0;

    // Sort by margin ratio (lowest first - most urgent)
    const sorted = [...this.liquidationQueue].sort(
      (a, b) => a.marginRatio - b.marginRatio
    );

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
  async scanAndLiquidate(): Promise<{ scanned: number; liquidated: number }> {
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
  startMonitoring(intervalMs: number): IntervalId {
    console.log(
      `[Liquidator] Starting liquidation monitoring every ${intervalMs}ms`
    );

    return setInterval(async () => {
      try {
        const result = await this.scanAndLiquidate();
        if (result.liquidated > 0) {
          console.log(
            `[Liquidator] Processed ${result.liquidated}/${result.scanned} liquidations`
          );
        }
      } catch (error) {
        console.error("[Liquidator] Monitoring error:", error);
      }
    }, intervalMs);
  }

  /**
   * Get liquidation statistics
   */
  getStats(): {
    totalLiquidations: number;
    totalProfit: number;
    queueLength: number;
  } {
    return {
      totalLiquidations: this.totalLiquidations,
      totalProfit: this.totalProfit,
      queueLength: this.liquidationQueue.length,
    };
  }

  /**
   * Check if a specific position is liquidatable
   */
  async isPositionLiquidatable(positionPubkey: PublicKey): Promise<boolean> {
    try {
      const position = await (this.program.account as any).position.fetch(positionPubkey);
      const market = await (this.program.account as any).market.fetch(position.market);

      const onChainMarket = await this.marketSync.getOnChainMarket(
        market.marketId
      );
      if (!onChainMarket) return false;

      const price = await this.priceOracle.getPriceWithCache(market.marketId);

      const positionData: OnChainPosition = {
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
    } catch {
      return false;
    }
  }
}

export default LiquidatorService;
