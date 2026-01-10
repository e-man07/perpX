"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const web3_js_1 = require("@solana/web3.js");
const anchor_1 = require("@coral-xyz/anchor");
const spl_token_1 = require("@solana/spl-token");
const dotenv = __importStar(require("dotenv"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const dflow_1 = require("./api/dflow");
const kalshi_1 = require("./api/kalshi");
const price_oracle_1 = require("./services/price-oracle");
const market_sync_1 = require("./services/market-sync");
const settlement_1 = require("./services/settlement");
const liquidator_1 = require("./services/liquidator");
// Load environment variables
dotenv.config();
// Load IDL
const IDL_PATH = path.join(__dirname, "../../target/idl/prediction_perps.json");
function loadConfig() {
    const privateKeyEnv = process.env.KEEPER_PRIVATE_KEY;
    if (!privateKeyEnv) {
        throw new Error("KEEPER_PRIVATE_KEY environment variable is required");
    }
    // Parse private key (supports both base58 and JSON array format)
    let keeperKeypair;
    try {
        if (privateKeyEnv.startsWith("[")) {
            // JSON array format
            const secretKey = Uint8Array.from(JSON.parse(privateKeyEnv));
            keeperKeypair = web3_js_1.Keypair.fromSecretKey(secretKey);
        }
        else {
            // Base58 format - try to decode
            const bs58 = require("bs58");
            const secretKey = bs58.decode(privateKeyEnv);
            keeperKeypair = web3_js_1.Keypair.fromSecretKey(secretKey);
        }
    }
    catch (error) {
        throw new Error(`Invalid KEEPER_PRIVATE_KEY format: ${error}`);
    }
    return {
        solanaRpcUrl: process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com",
        programId: new web3_js_1.PublicKey(process.env.PROGRAM_ID || "92VwvmAhkWUoHypddaPpJKRLuMKwLAJfmDq2fAuMzubk"),
        keeperKeypair,
        dflowApiUrl: process.env.DFLOW_API_URL || "https://prediction-markets-api.dflow.net",
        dflowApiKey: process.env.DFLOW_API_KEY,
        kalshiApiUrl: process.env.KALSHI_API_URL ||
            "https://api.elections.kalshi.com/trade-api/v2",
        priceUpdateIntervalMs: parseInt(process.env.PRICE_UPDATE_INTERVAL_MS || "5000"),
        settlementCheckIntervalMs: parseInt(process.env.SETTLEMENT_CHECK_INTERVAL_MS || "60000"),
        liquidationScanIntervalMs: parseInt(process.env.LIQUIDATION_SCAN_INTERVAL_MS || "10000"),
        dryRun: process.env.DRY_RUN === "true",
    };
}
async function loadProgram(connection, wallet, programId) {
    // Check if IDL file exists
    if (!fs.existsSync(IDL_PATH)) {
        throw new Error(`IDL file not found at ${IDL_PATH}. Run 'anchor build' first.`);
    }
    const idl = JSON.parse(fs.readFileSync(IDL_PATH, "utf-8"));
    const provider = new anchor_1.AnchorProvider(connection, wallet, {
        commitment: "confirmed",
    });
    return new anchor_1.Program(idl, provider);
}
class Keeper {
    constructor(config) {
        this.intervals = [];
        this.isRunning = false;
        this.config = config;
        this.connection = new web3_js_1.Connection(config.solanaRpcUrl, "confirmed");
        // Initialize API clients
        this.dflow = new dflow_1.DFlowClient(config.dflowApiUrl, config.dflowApiKey, config.dflowApiUrl.replace("https://", "wss://") + "/api/v1/ws");
        this.kalshi = new kalshi_1.KalshiClient(config.kalshiApiUrl);
    }
    async initialize() {
        console.log("===========================================");
        console.log("  Prediction Perps Keeper Bot");
        console.log("===========================================");
        console.log(`RPC: ${this.config.solanaRpcUrl}`);
        console.log(`Program ID: ${this.config.programId.toBase58()}`);
        console.log(`Keeper: ${this.config.keeperKeypair.publicKey.toBase58()}`);
        console.log(`Dry Run: ${this.config.dryRun}`);
        console.log("===========================================\n");
        // Check keeper balance
        const balance = await this.connection.getBalance(this.config.keeperKeypair.publicKey);
        console.log(`Keeper SOL balance: ${balance / 1e9} SOL`);
        if (balance < 0.1 * 1e9) {
            console.warn("WARNING: Low SOL balance. Consider adding more SOL.");
        }
        // Load program
        const wallet = new anchor_1.Wallet(this.config.keeperKeypair);
        this.program = await loadProgram(this.connection, wallet, this.config.programId);
        console.log("Program loaded successfully");
        // Initialize price oracle
        this.priceOracle = new price_oracle_1.PriceOracle(this.dflow, this.kalshi);
        // Get config account to find collateral mint
        const [configPda] = web3_js_1.PublicKey.findProgramAddressSync([Buffer.from("global_config")], this.config.programId);
        let collateralMint;
        try {
            const config = await this.program.account.globalConfig.fetch(configPda);
            collateralMint = config.collateralMint;
            console.log(`Collateral mint: ${collateralMint.toBase58()}`);
        }
        catch (error) {
            console.warn("Could not fetch config - protocol may not be initialized");
            collateralMint = web3_js_1.PublicKey.default;
        }
        // Initialize market sync service
        this.marketSync = new market_sync_1.MarketSyncService(this.connection, this.program, this.dflow, this.kalshi, {
            programId: this.config.programId,
            authority: this.config.keeperKeypair,
            maxPositionSize: new anchor_1.BN(1000000000000), // 1M contracts
            maxOpenInterest: new anchor_1.BN(10000000000000), // 10M contracts
            settlementDelay: 3600, // 1 hour
        });
        // Initialize settlement service
        this.settlementService = new settlement_1.SettlementService(this.connection, this.program, this.dflow, this.kalshi, this.marketSync, {
            programId: this.config.programId,
            authority: this.config.keeperKeypair,
            requireBothSources: false, // Use single source for now
            maxSettlementRetries: 3,
        });
        // Initialize liquidator
        const liquidatorCollateral = await (0, spl_token_1.getAssociatedTokenAddress)(collateralMint, this.config.keeperKeypair.publicKey);
        this.liquidator = new liquidator_1.LiquidatorService(this.connection, this.program, this.priceOracle, this.marketSync, {
            programId: this.config.programId,
            liquidatorKeypair: this.config.keeperKeypair,
            liquidatorCollateralAccount: liquidatorCollateral,
            minProfitThreshold: 1000000, // 1 USDC
            maxPositionsPerScan: 10,
            dryRun: this.config.dryRun,
        });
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
    async start() {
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
        const settlementInterval = this.settlementService.startMonitoring(this.config.settlementCheckIntervalMs);
        this.intervals.push(settlementInterval);
        // Start liquidation monitoring
        const liquidationInterval = this.liquidator.startMonitoring(this.config.liquidationScanIntervalMs);
        this.intervals.push(liquidationInterval);
        console.log("All services started. Keeper is running.\n");
        console.log("Press Ctrl+C to stop.\n");
    }
    startPriceUpdates() {
        console.log(`[Price] Starting price updates every ${this.config.priceUpdateIntervalMs}ms`);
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
            }
            catch (error) {
                console.error("[Price] Update error:", error);
            }
        }, this.config.priceUpdateIntervalMs);
    }
    async updateMarkPrice(market, newPrice) {
        try {
            const [configPda] = web3_js_1.PublicKey.findProgramAddressSync([Buffer.from("global_config")], this.config.programId);
            await this.program.methods
                .updateMarkPrice(new anchor_1.BN(newPrice))
                .accounts({
                authority: this.config.keeperKeypair.publicKey,
                config: configPda,
                market: market.publicKey,
            })
                .signers([this.config.keeperKeypair])
                .rpc();
            console.log(`[Price] Updated ${market.marketId}: ${market.markPrice} -> ${newPrice}`);
        }
        catch (error) {
            console.error(`[Price] Failed to update ${market.marketId}:`, error);
        }
    }
    stop() {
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
    async syncMarkets() {
        console.log("Syncing markets from DFlow...");
        return this.marketSync.syncFromDFlow();
    }
    async checkSettlements() {
        console.log("Checking settlements...");
        const settled = await this.settlementService.checkAndProcessSettlements();
        console.log(`Settled ${settled.length} markets`);
    }
    async scanLiquidations() {
        console.log("Scanning for liquidations...");
        const result = await this.liquidator.scanAndLiquidate();
        console.log(`Scanned ${result.scanned} positions, liquidated ${result.liquidated}`);
    }
    async getStatus() {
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
    }
    catch (error) {
        console.error("Fatal error:", error);
        process.exit(1);
    }
}
main();
//# sourceMappingURL=index.js.map