import { Program } from "@coral-xyz/anchor";
import { PublicKey, Keypair, SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddress } from "@solana/spl-token";
import {
  PROGRAM_ID,
  USDC_MINT,
  getGlobalConfigPDA,
  getInsuranceFundPDA,
  getInsuranceVaultPDA,
  getMarketVaultPDA,
  KEEPER_CONFIG,
} from "./config";
import { Position, Market, LiquidationCandidate, GlobalConfig } from "./types";

export class Liquidator {
  private program: Program;
  private keeper: Keypair;
  private keeperCollateral: PublicKey | null = null;

  constructor(program: Program, keeper: Keypair) {
    this.program = program;
    this.keeper = keeper;
  }

  async initialize(): Promise<void> {
    this.keeperCollateral = await getAssociatedTokenAddress(
      USDC_MINT,
      this.keeper.publicKey
    );
    console.log("Liquidator initialized");
    console.log("  Keeper:", this.keeper.publicKey.toBase58());
    console.log("  Keeper collateral:", this.keeperCollateral.toBase58());
  }

  async fetchAllPositions(): Promise<Position[]> {
    try {
      const positionAccounts = await (this.program.account as any).position.all();

      return positionAccounts
        .filter((acc: any) => acc.account.size > 0)
        .map((acc: any) => this.parsePosition(acc));
    } catch (error) {
      console.error("Failed to fetch positions:", error);
      return [];
    }
  }

  async fetchAllMarkets(): Promise<Market[]> {
    try {
      const marketAccounts = await (this.program.account as any).market.all();
      return marketAccounts.map((acc: any) => this.parseMarket(acc));
    } catch (error) {
      console.error("Failed to fetch markets:", error);
      return [];
    }
  }

  async fetchConfig(): Promise<GlobalConfig | null> {
    try {
      const [configPDA] = getGlobalConfigPDA();
      const config = await (this.program.account as any).globalConfig.fetch(configPDA);
      return {
        authority: config.authority,
        collateralMint: config.collateralMint,
        maintenanceMarginBps: config.maintenanceMarginBps,
        liquidationFeeBps: config.liquidationFeeBps,
        insuranceFundFeeBps: config.insuranceFundFeeBps,
        tradingFeeBps: config.tradingFeeBps,
        maxLeverage: config.maxLeverage,
        isPaused: config.isPaused,
      };
    } catch (error) {
      console.error("Failed to fetch config:", error);
      return null;
    }
  }

  async findLiquidationCandidates(): Promise<LiquidationCandidate[]> {
    const [positions, markets, config] = await Promise.all([
      this.fetchAllPositions(),
      this.fetchAllMarkets(),
      this.fetchConfig(),
    ]);

    if (!config) {
      console.error("Failed to fetch config");
      return [];
    }

    const marketMap = new Map<string, Market>();
    for (const market of markets) {
      marketMap.set(market.publicKey.toBase58(), market);
    }

    const candidates: LiquidationCandidate[] = [];

    for (const position of positions) {
      const market = marketMap.get(position.market.toBase58());
      if (!market) continue;

      const currentPrice = market.markPrice;
      const unrealizedPnl = this.calcUnrealizedPnl(
        position.side,
        position.size,
        position.entryPrice,
        currentPrice
      );
      const notional = this.calcNotional(position.size, currentPrice);
      const equity = position.collateral + unrealizedPnl;
      const marginRatio = notional > 0 ? (equity / notional) * 10000 : 10000;

      if (marginRatio < config.maintenanceMarginBps) {
        const estimatedProfit = equity > 0
          ? Math.floor((equity * config.liquidationFeeBps) / 10000)
          : 0;

        if (estimatedProfit >= KEEPER_CONFIG.minLiquidationProfit) {
          candidates.push({
            position,
            market,
            currentMarginRatio: marginRatio,
            estimatedProfit,
          });
        }
      }
    }

    candidates.sort((a, b) => b.estimatedProfit - a.estimatedProfit);

    return candidates.slice(0, KEEPER_CONFIG.maxPositionsPerBatch);
  }

  async liquidate(candidate: LiquidationCandidate): Promise<string | null> {
    if (!this.keeperCollateral) {
      throw new Error("Liquidator not initialized");
    }

    try {
      const [configPDA] = getGlobalConfigPDA();
      const [insuranceFundPDA] = getInsuranceFundPDA();
      const [insuranceVaultPDA] = getInsuranceVaultPDA();
      const [marketVaultPDA] = getMarketVaultPDA(candidate.market.marketIndex);

      const ownerCollateral = await getAssociatedTokenAddress(
        USDC_MINT,
        candidate.position.owner
      );

      const tx = await (this.program.methods as any)
        .liquidate()
        .accounts({
          liquidator: this.keeper.publicKey,
          owner: candidate.position.owner,
          config: configPDA,
          market: candidate.market.publicKey,
          position: candidate.position.publicKey,
          insuranceFund: insuranceFundPDA,
          insuranceVault: insuranceVaultPDA,
          marketVault: marketVaultPDA,
          liquidatorCollateral: this.keeperCollateral,
          ownerCollateral,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([this.keeper])
        .rpc();

      console.log("Liquidated position " + candidate.position.publicKey.toBase58());
      console.log("  Owner: " + candidate.position.owner.toBase58());
      console.log("  Profit: " + (candidate.estimatedProfit / 1_000_000) + " USDC");
      console.log("  TX: " + tx);

      return tx;
    } catch (error: any) {
      console.error("Failed to liquidate position " + candidate.position.publicKey.toBase58() + ":", error.message);
      return null;
    }
  }

  async runOnce(): Promise<{ executed: number; profit: number }> {
    console.log("\n--- Scanning for liquidations ---");

    const candidates = await this.findLiquidationCandidates();
    console.log("Found " + candidates.length + " liquidation candidates");

    let executed = 0;
    let profit = 0;

    for (const candidate of candidates) {
      const tx = await this.liquidate(candidate);
      if (tx) {
        executed++;
        profit += candidate.estimatedProfit;
      }
      await this.sleep(500);
    }

    return { executed, profit };
  }

  private parsePosition(acc: any): Position {
    return {
      publicKey: acc.publicKey,
      owner: acc.account.owner,
      market: acc.account.market,
      marketIndex: acc.account.marketIndex || 0,
      side: acc.account.side?.long ? "long" : "short",
      size: acc.account.size?.toNumber?.() || acc.account.size || 0,
      entryPrice: acc.account.entryPrice?.toNumber?.() || acc.account.entryPrice || 0,
      leverage: acc.account.leverage || 1,
      collateral: acc.account.collateral?.toNumber?.() || acc.account.collateral || 0,
      unrealizedPnl: acc.account.unrealizedPnl?.toNumber?.() || 0,
      liquidationPrice: acc.account.liquidationPrice?.toNumber?.() || 0,
      marginRatio: acc.account.lastMarginRatio?.toNumber?.() || 0,
      openedAt: acc.account.openedAt?.toNumber?.() || 0,
    };
  }

  private parseMarket(acc: any): Market {
    let marketId = "";
    if (acc.account.marketId) {
      if (typeof acc.account.marketId === "string") {
        marketId = acc.account.marketId;
      } else if (Array.isArray(acc.account.marketId) || acc.account.marketId instanceof Uint8Array) {
        // Decode byte array as UTF-8 string
        const bytes = Array.isArray(acc.account.marketId)
          ? new Uint8Array(acc.account.marketId)
          : acc.account.marketId;
        marketId = new TextDecoder().decode(bytes).replace(/\0/g, "").trim();
      } else if (acc.account.marketId.toString) {
        marketId = acc.account.marketId.toString().replace(/\0/g, "").trim();
      }
    }

    return {
      publicKey: acc.publicKey,
      marketIndex: acc.account.marketIndex || 0,
      marketId,
      status: this.parseMarketStatus(acc.account.status),
      markPrice: acc.account.markPrice?.toNumber?.() || acc.account.markPrice || 50,
      lastPrice: acc.account.lastPrice?.toNumber?.() || acc.account.lastPrice || 50,
      expiryTimestamp: acc.account.expiryTimestamp?.toNumber?.() || 0,
      settlementPrice: acc.account.settlementPrice?.toNumber?.() || null,
      totalLongSize: acc.account.totalLongSize?.toNumber?.() || 0,
      totalShortSize: acc.account.totalShortSize?.toNumber?.() || 0,
      openInterest: acc.account.openInterest?.toNumber?.() || 0,
    };
  }

  private parseMarketStatus(status: any): Market["status"] {
    if (status?.initializing) return "initializing";
    if (status?.active) return "active";
    if (status?.paused) return "paused";
    if (status?.expired) return "expired";
    if (status?.settling) return "settling";
    if (status?.settled) return "settled";
    return "active";
  }

  private calcUnrealizedPnl(
    side: "long" | "short",
    size: number,
    entryPrice: number,
    currentPrice: number
  ): number {
    const priceDiff = currentPrice - entryPrice;
    if (side === "long") {
      return priceDiff * size;
    } else {
      return -priceDiff * size;
    }
  }

  private calcNotional(size: number, price: number): number {
    return (size * price) / 100;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
