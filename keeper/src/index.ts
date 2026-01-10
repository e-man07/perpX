import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { Program, AnchorProvider, Wallet, BN } from "@coral-xyz/anchor";
import { getAssociatedTokenAddress } from "@solana/spl-token";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

import { DFlowClient } from "./api/dflow";
import { KalshiClient } from "./api/kalshi";
import { PriceOracle } from "./services/price-oracle";
import { MarketSyncService } from "./services/market-sync";
import { SettlementService } from "./services/settlement";
import { LiquidatorService } from "./services/liquidator";

// Type alias for intervals
type IntervalId = ReturnType<typeof setInterval>;

// Load environment variables
dotenv.config();

// Load IDL
const IDL_PATH = path.join(__dirname, "../../target/idl/prediction_perps.json");

interface KeeperConfig {
  solanaRpcUrl: string;
  programId: PublicKey;
  keeperKeypair: Keypair;
  dflowApiUrl: string;
  dflowApiKey?: string;
  kalshiApiUrl: string;
  priceUpdateIntervalMs: number;
  settlementCheckIntervalMs: number;
  liquidationScanIntervalMs: number;
  dryRun: boolean;
}

function loadConfig(): KeeperConfig {
  const privateKeyEnv = process.env.KEEPER_PRIVATE_KEY;
  if (!privateKeyEnv) {
    throw new Error("KEEPER_PRIVATE_KEY environment variable is required");
  }

  // Parse private key (supports both base58 and JSON array format)
  let keeperKeypair: Keypair;
  try {
    if (privateKeyEnv.startsWith("[")) {
      // JSON array format
      const secretKey = Uint8Array.from(JSON.parse(privateKeyEnv));
      keeperKeypair = Keypair.fromSecretKey(secretKey);
    } else {
      // Base58 format - try to decode
      const bs58 = require("bs58");
      const secretKey = bs58.decode(privateKeyEnv);
      keeperKeypair = Keypair.fromSecretKey(secretKey);
    }
  } catch (error) {
    throw new Error(`Invalid KEEPER_PRIVATE_KEY format: ${error}`);
  }

  return {
    solanaRpcUrl: process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com",
    programId: new PublicKey(
      process.env.PROGRAM_ID || "92VwvmAhkWUoHypddaPpJKRLuMKwLAJfmDq2fAuMzubk"
    ),
    keeperKeypair,
    dflowApiUrl: process.env.DFLOW_API_URL || "https://prediction-markets-api.dflow.net",
    dflowApiKey: process.env.DFLOW_API_KEY,
    kalshiApiUrl:
      process.env.KALSHI_API_URL ||
      "https://api.elections.kalshi.com/trade-api/v2",
    priceUpdateIntervalMs: parseInt(
      process.env.PRICE_UPDATE_INTERVAL_MS || "5000"
    ),
    settlementCheckIntervalMs: parseInt(
      process.env.SETTLEMENT_CHECK_INTERVAL_MS || "60000"
    ),
    liquidationScanIntervalMs: parseInt(
      process.env.LIQUIDATION_SCAN_INTERVAL_MS || "10000"
    ),
    dryRun: process.env.DRY_RUN === "true",
  };
}

async function loadProgram(
  connection: Connection,
  wallet: Wallet,
  programId: PublicKey
): Promise<Program> {
  // Check if IDL file exists
  if (!fs.existsSync(IDL_PATH)) {
    throw new Error(`IDL file not found at ${IDL_PATH}. Run 'anchor build' first.`);
  }

  const idl = JSON.parse(fs.readFileSync(IDL_PATH, "utf-8"));
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });

  return new Program(idl, provider);
}

class Keeper {
  private config: KeeperConfig;
  private connection: Connection;
  private program!: Program<any>;
  private dflow: DFlowClient;
  private kalshi: KalshiClient;
  private priceOracle!: PriceOracle;
  private marketSync!: MarketSyncService;
  private settlementService!: SettlementService;
  private liquidator!: LiquidatorService;
  private intervals: IntervalId[] = [];
  private isRunning = false;

  constructor(config: KeeperConfig) {
    this.config = config;
    this.connection = new Connection(config.solanaRpcUrl, "confirmed");

    // Initialize API clients
    this.dflow = new DFlowClient(
      config.dflowApiUrl,
      config.dflowApiKey,
      config.dflowApiUrl.replace("https://", "wss://") + "/api/v1/ws"
    );
    this.kalshi = new KalshiClient(config.kalshiApiUrl);
  }

  async initialize(): Promise<void> {
    console.log("===========================================");
    console.log("  Prediction Perps Keeper Bot");
    console.log("===========================================");
    console.log(`RPC: ${this.config.solanaRpcUrl}`);
    console.log(`Program ID: ${this.config.programId.toBase58()}`);
    console.log(`Keeper: ${this.config.keeperKeypair.publicKey.toBase58()}`);
    console.log(`Dry Run: ${this.config.dryRun}`);
    console.log("===========================================\n");

    // Check keeper balance
    const balance = await this.connection.getBalance(
      this.config.keeperKeypair.publicKey
    );
    console.log(`Keeper SOL balance: ${balance / 1e9} SOL`);

    if (balance < 0.1 * 1e9) {
      console.warn("WARNING: Low SOL balance. Consider adding more SOL.");
    }

    // Load program
    const wallet = new Wallet(this.config.keeperKeypair);
    this.program = await loadProgram(
      this.connection,
      wallet,
      this.config.programId
    );
    console.log("Program loaded successfully");

    // Initialize price oracle
    this.priceOracle = new PriceOracle(this.dflow, this.kalshi);

    // Get config account to find collateral mint
    const [configPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("global_config")],
      this.config.programId
    );

    let collateralMint: PublicKey;
    try {
      const config = await (this.program.account as any).globalConfig.fetch(configPda);
      collateralMint = config.collateralMint;
      console.log(`Collateral mint: ${collateralMint.toBase58()}`);
    } catch (error) {
      console.warn("Could not fetch config - protocol may not be initialized");
      collateralMint = PublicKey.default;
    }

    // Initialize market sync service
    this.marketSync = new MarketSyncService(
      this.connection,
      this.program,
      this.dflow,
      this.kalshi,
      {
        programId: this.config.programId,
        authority: this.config.keeperKeypair,
        maxPositionSize: new BN(1_000_000_000_000), // 1M contracts
        maxOpenInterest: new BN(10_000_000_000_000), // 10M contracts
        settlementDelay: 3600, // 1 hour
      }
    );

    // Initialize settlement service
    this.settlementService = new SettlementService(
      this.connection,
      this.program,
      this.dflow,
      this.kalshi,
      this.marketSync,
      {
        programId: this.config.programId,
        authority: this.config.keeperKeypair,
        requireBothSources: false, // Use single source for now
        maxSettlementRetries: 3,
      }
    );

    // Initialize liquidator
    const liquidatorCollateral = await getAssociatedTokenAddress(
      collateralMint,
      this.config.keeperKeypair.publicKey
    );

    this.liquidator = new LiquidatorService(
      this.connection,
      this.program,
      this.priceOracle,
      this.marketSync,
      {
        programId: this.config.programId,
        liquidatorKeypair: this.config.keeperKeypair,
        liquidatorCollateralAccount: liquidatorCollateral,
        minProfitThreshold: 1_000_000, // 1 USDC
        maxPositionsPerScan: 10,
        dryRun: this.config.dryRun,
      }
    );

    // Health check APIs
    console.log("\nChecking API connectivity...");
    const health = await this.priceOracle.healthCheck();
    console.log(`DFlow API: ${health.dflow ? "OK" : "FAILED"}`);
    console.log(`Kalshi API: ${health.kalshi ? "OK" : "FAILED"}`);

    if (!health.dflow && !health.kalshi) {
      throw new Error("Both APIs are unreachable. Cannot start keeper.");
    }

    console.log("\nKeeper initialized successfully!\n");
  }

  async start(): Promise<void> {
    if (this.isRunning) {
      console.warn("Keeper is already running");
      return;
    }

    this.isRunning = true;
    console.log("Starting keeper services...\n");

    // Start price update loop
    const priceInterval = this.startPriceUpdates();
    this.intervals.push(priceInterval);

    // Start settlement monitoring
    const settlementInterval = this.settlementService.startMonitoring(
      this.config.settlementCheckIntervalMs
    );
    this.intervals.push(settlementInterval);

    // Start liquidation monitoring
    const liquidationInterval = this.liquidator.startMonitoring(
      this.config.liquidationScanIntervalMs
    );
    this.intervals.push(liquidationInterval);

    console.log("All services started. Keeper is running.\n");
    console.log("Press Ctrl+C to stop.\n");
  }

  private startPriceUpdates(): IntervalId {
    console.log(
      `[Price] Starting price updates every ${this.config.priceUpdateIntervalMs}ms`
    );

    return setInterval(async () => {
      try {
        // Get active markets
        const markets = await this.marketSync.getActiveMarkets();

        if (markets.length === 0) {
          return;
        }

        // Get prices for all markets
        const tickers = markets.map((m) => m.marketId);
        const prices = await this.priceOracle.getPrices(tickers);

        // Update on-chain prices
        for (const market of markets) {
          const price = prices.get(market.marketId);
          if (price && price.price !== market.markPrice) {
            await this.updateMarkPrice(market, price.price);
          }
        }
      } catch (error) {
        console.error("[Price] Update error:", error);
      }
    }, this.config.priceUpdateIntervalMs);
  }

  private async updateMarkPrice(
    market: { publicKey: PublicKey; marketId: string; markPrice: number },
    newPrice: number
  ): Promise<void> {
    try {
      const [configPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("global_config")],
        this.config.programId
      );

      await (this.program.methods as any)
        .updateMarkPrice(new BN(newPrice))
        .accounts({
          authority: this.config.keeperKeypair.publicKey,
          config: configPda,
          market: market.publicKey,
        })
        .signers([this.config.keeperKeypair])
        .rpc();

      console.log(
        `[Price] Updated ${market.marketId}: ${market.markPrice} -> ${newPrice}`
      );
    } catch (error) {
      console.error(`[Price] Failed to update ${market.marketId}:`, error);
    }
  }

  stop(): void {
    console.log("\nStopping keeper...");
    this.isRunning = false;

    // Clear all intervals
    this.intervals.forEach((interval) => clearInterval(interval));
    this.intervals = [];

    // Close WebSocket connections
    this.dflow.closeWebSocket();
    this.kalshi.closeWebSocket();

    console.log("Keeper stopped.");
  }

  // Utility methods for CLI
  async syncMarkets(): Promise<string[]> {
    console.log("Syncing markets from DFlow...");
    return this.marketSync.syncFromDFlow();
  }

  async checkSettlements(): Promise<void> {
    console.log("Checking settlements...");
    const settled = await this.settlementService.checkAndProcessSettlements();
    console.log(`Settled ${settled.length} markets`);
  }

  async scanLiquidations(): Promise<void> {
    console.log("Scanning for liquidations...");
    const result = await this.liquidator.scanAndLiquidate();
    console.log(
      `Scanned ${result.scanned} positions, liquidated ${result.liquidated}`
    );
  }

  async getStatus(): Promise<void> {
    const markets = await this.marketSync.getActiveMarkets();
    const health = await this.priceOracle.healthCheck();
    const liquidatorStats = this.liquidator.getStats();

    console.log("\n=== Keeper Status ===");
    console.log(`Active markets: ${markets.length}`);
    console.log(`DFlow API: ${health.dflow ? "OK" : "DOWN"}`);
    console.log(`Kalshi API: ${health.kalshi ? "OK" : "DOWN"}`);
    console.log(`Total liquidations: ${liquidatorStats.totalLiquidations}`);
    console.log(`Pending liquidations: ${liquidatorStats.queueLength}`);
    console.log("=====================\n");
  }
}

// Main entry point
async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  try {
    const config = loadConfig();
    const keeper = new Keeper(config);
    await keeper.initialize();

    // Handle different commands
    switch (command) {
      case "run":
        await keeper.start();
        // Keep running until interrupted
        process.on("SIGINT", () => {
          keeper.stop();
          process.exit(0);
        });
        break;

      case "sync-markets":
        await keeper.syncMarkets();
        break;

      case "check-settlements":
        await keeper.checkSettlements();
        break;

      case "scan-liquidations":
        await keeper.scanLiquidations();
        break;

      case "status":
        await keeper.getStatus();
        break;

      default:
        console.log("Usage: ts-node src/index.ts <command>");
        console.log("");
        console.log("Commands:");
        console.log("  run               Start the keeper bot");
        console.log("  sync-markets      Sync markets from DFlow/Kalshi");
        console.log("  check-settlements Check and process settlements");
        console.log("  scan-liquidations Scan and execute liquidations");
        console.log("  status            Show keeper status");
        break;
    }
  } catch (error) {
    console.error("Fatal error:", error);
    process.exit(1);
  }
}

main();
