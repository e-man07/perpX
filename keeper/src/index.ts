import { Connection, Keypair } from "@solana/web3.js";
import { Program, AnchorProvider, Wallet } from "@coral-xyz/anchor";
import dotenv from "dotenv";

import {
  PROGRAM_ID,
  KEEPER_CONFIG,
  loadKeeperWallet,
  loadIDL,
} from "./config";
import { Liquidator } from "./liquidator";
import { Settler } from "./settler";
import { PriceUpdater } from "./priceUpdater";
import { KeeperStats } from "./types";

dotenv.config();

class Keeper {
  private connection: Connection;
  private program: Program;
  private keeper: Keypair;
  private liquidator: Liquidator;
  private settler: Settler;
  private priceUpdater: PriceUpdater;
  private stats: KeeperStats;
  private isRunning = false;

  constructor() {
    this.connection = new Connection(KEEPER_CONFIG.rpcEndpoint, "confirmed");
    this.keeper = loadKeeperWallet();

    const wallet = new Wallet(this.keeper);
    const provider = new AnchorProvider(this.connection, wallet, {
      commitment: "confirmed",
    });

    const idl = loadIDL();
    this.program = new Program(idl, provider);

    this.liquidator = new Liquidator(this.program, this.keeper);
    this.settler = new Settler(this.program, this.keeper);
    this.priceUpdater = new PriceUpdater(this.program, this.keeper);

    this.stats = {
      liquidationsExecuted: 0,
      liquidationsProfit: 0,
      settlementsExecuted: 0,
      priceUpdatesExecuted: 0,
      errors: 0,
      startTime: Date.now(),
    };
  }

  async initialize(): Promise<void> {
    console.log("=========================================");
    console.log("  Prediction Perps Keeper Bot");
    console.log("=========================================");
    console.log("RPC: " + KEEPER_CONFIG.rpcEndpoint);
    console.log("Program ID: " + PROGRAM_ID.toBase58());
    console.log("Keeper: " + this.keeper.publicKey.toBase58());
    console.log("=========================================\n");

    // Check keeper SOL balance
    const balance = await this.connection.getBalance(this.keeper.publicKey);
    console.log("Keeper SOL balance: " + (balance / 1e9).toFixed(4) + " SOL");

    if (balance < 0.1 * 1e9) {
      console.warn("WARNING: Low SOL balance. Add more SOL for transaction fees.");
    }

    // Initialize services
    await this.liquidator.initialize();
    await this.settler.initialize();
    await this.priceUpdater.initialize();

    console.log("\nKeeper initialized successfully!\n");
  }

  async runLoop(): Promise<void> {
    this.isRunning = true;
    console.log("Starting keeper loop...\n");

    let lastLiquidationRun = 0;
    let lastSettlementRun = 0;
    let lastPriceUpdateRun = 0;

    while (this.isRunning) {
      const now = Date.now();

      try {
        // Run liquidations
        if (now - lastLiquidationRun >= KEEPER_CONFIG.liquidationInterval) {
          const result = await this.liquidator.runOnce();
          this.stats.liquidationsExecuted += result.executed;
          this.stats.liquidationsProfit += result.profit;
          lastLiquidationRun = now;
        }

        // Run settlements
        if (now - lastSettlementRun >= KEEPER_CONFIG.settlementInterval) {
          const result = await this.settler.runOnce();
          this.stats.settlementsExecuted += result.executed;
          lastSettlementRun = now;
        }

        // Run price updates
        if (now - lastPriceUpdateRun >= KEEPER_CONFIG.priceUpdateInterval) {
          const result = await this.priceUpdater.runOnce();
          this.stats.priceUpdatesExecuted += result.updated;
          lastPriceUpdateRun = now;
        }
      } catch (error: any) {
        console.error("Error in keeper loop:", error.message);
        this.stats.errors++;
      }

      // Sleep for a bit
      await this.sleep(1000);
    }
  }

  async runOnce(mode: "liquidate" | "settle" | "update-prices"): Promise<void> {
    switch (mode) {
      case "liquidate":
        const liquidationResult = await this.liquidator.runOnce();
        console.log("\nLiquidation complete:");
        console.log("  Executed: " + liquidationResult.executed);
        console.log("  Profit: " + (liquidationResult.profit / 1_000_000).toFixed(2) + " USDC");
        break;

      case "settle":
        const settlementResult = await this.settler.runOnce();
        console.log("\nSettlement complete:");
        console.log("  Executed: " + settlementResult.executed);
        break;

      case "update-prices":
        const priceResult = await this.priceUpdater.runOnce();
        console.log("\nPrice update complete:");
        console.log("  Updated: " + priceResult.updated);
        break;
    }
  }

  printStats(): void {
    const runTime = (Date.now() - this.stats.startTime) / 1000 / 60;
    console.log("\n=========================================");
    console.log("  Keeper Statistics");
    console.log("=========================================");
    console.log("Runtime: " + runTime.toFixed(1) + " minutes");
    console.log("Liquidations: " + this.stats.liquidationsExecuted);
    console.log("Profit: " + (this.stats.liquidationsProfit / 1_000_000).toFixed(2) + " USDC");
    console.log("Settlements: " + this.stats.settlementsExecuted);
    console.log("Price Updates: " + this.stats.priceUpdatesExecuted);
    console.log("Errors: " + this.stats.errors);
    console.log("=========================================\n");
  }

  stop(): void {
    this.isRunning = false;
    console.log("\nStopping keeper...");
    this.printStats();
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

async function main() {
  const args = process.argv.slice(2);

  try {
    const keeper = new Keeper();
    await keeper.initialize();

    // Handle commands
    if (args.includes("--liquidate")) {
      await keeper.runOnce("liquidate");
    } else if (args.includes("--settle")) {
      await keeper.runOnce("settle");
    } else if (args.includes("--update-prices")) {
      await keeper.runOnce("update-prices");
    } else {
      // Run full loop
      process.on("SIGINT", () => {
        keeper.stop();
        process.exit(0);
      });

      await keeper.runLoop();
    }
  } catch (error: any) {
    console.error("Fatal error:", error.message);
    process.exit(1);
  }
}

main();
