/**
 * Sync Kalshi markets to on-chain markets
 *
 * Run with: npx ts-node scripts/sync-kalshi-markets.ts
 *
 * This will:
 * 1. Fetch active Kalshi markets
 * 2. Create on-chain markets for each one (if not already created)
 * 3. Generate a market registry JSON file for the frontend
 */

import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  Connection,
  clusterApiUrl
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

// Program ID (deployed to devnet)
const PROGRAM_ID = new PublicKey("C5aeAdDofqXDwf39wPz21DXajvgu993UeghATenu9xyN");

// Circle's official Solana devnet USDC mint
const CIRCLE_USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

// Kalshi API
const KALSHI_API_URL = "https://api.elections.kalshi.com/trade-api/v2";

// Known event series that have single-outcome markets (same as frontend)
const EVENT_SERIES = [
  "KXFED",       // Federal Reserve rate decisions
  "KXCPI",       // CPI inflation data
  "KXJOBS",      // Jobs reports
  "KXGDP",       // GDP data
  "KXBTC",       // Bitcoin price
  "KXETH",       // Ethereum price
  "INX",         // S&P 500
  "NASDAQ100",   // Nasdaq
];

// Output paths
const REGISTRY_PATH = path.join(__dirname, "../app/src/lib/market-registry.json");

// Load IDL
const idlPath = path.join(__dirname, "../target/idl/prediction_perps.json");
const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));

// Market registry type
interface MarketRegistry {
  [ticker: string]: {
    marketIndex: number;
    marketPda: string;
    title: string;
    expiryTimestamp: number;
    createdAt: string;
  };
}

// PDA helpers
function findConfigPda(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("global_config")],
    PROGRAM_ID
  );
}

function findMarketPda(marketIndex: number): [PublicKey, number] {
  const indexBuffer = Buffer.alloc(4);
  indexBuffer.writeUInt32LE(marketIndex);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("market"), indexBuffer],
    PROGRAM_ID
  );
}

function findMarketVaultPda(marketIndex: number): [PublicKey, number] {
  const indexBuffer = Buffer.alloc(4);
  indexBuffer.writeUInt32LE(marketIndex);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("market_vault"), indexBuffer],
    PROGRAM_ID
  );
}

// Fetch events from a series
async function fetchSeriesEvents(seriesTicker: string): Promise<any[]> {
  try {
    const response = await fetch(
      `${KALSHI_API_URL}/events?series_ticker=${seriesTicker}&limit=10`
    );
    if (!response.ok) return [];
    const data: any = await response.json();
    return data.events || [];
  } catch {
    return [];
  }
}

// Fetch markets from an event
async function fetchEventMarkets(eventTicker: string): Promise<any[]> {
  try {
    const response = await fetch(
      `${KALSHI_API_URL}/markets?event_ticker=${eventTicker}&limit=50`
    );
    if (!response.ok) return [];
    const data: any = await response.json();
    return data.markets || [];
  } catch {
    return [];
  }
}

// Fetch all markets from curated event series
async function fetchKalshiMarkets(): Promise<any[]> {
  console.log("   Fetching from event series:", EVENT_SERIES.join(", "));

  // Fetch events from all known series in parallel
  const eventPromises = EVENT_SERIES.map(series => fetchSeriesEvents(series));
  const eventArrays = await Promise.all(eventPromises);
  const allEvents = eventArrays.flat();

  console.log(`   Found ${allEvents.length} events`);

  // Fetch markets from each event in parallel
  const marketPromises = allEvents.map(event => fetchEventMarkets(event.event_ticker));
  const marketArrays = await Promise.all(marketPromises);
  const allMarkets = marketArrays.flat();

  return allMarkets;
}

// Detect category from ticker
function detectCategory(ticker: string): any {
  const t = ticker.toUpperCase();

  if (t.includes("FED") || t.includes("FOMC") || t.includes("RATE")) {
    return { economics: {} };
  }
  if (t.includes("PRES") || t.includes("ELECTION") || t.includes("VOTE")) {
    return { politics: {} };
  }
  if (t.includes("BTC") || t.includes("ETH") || t.includes("CRYPTO") || t.includes("BITCOIN")) {
    return { crypto: {} };
  }
  if (t.includes("NFL") || t.includes("NBA") || t.includes("MLB") || t.includes("SPORT")) {
    return { sports: {} };
  }
  if (t.includes("WEATHER") || t.includes("TEMP") || t.includes("HURRICANE")) {
    return { weather: {} };
  }

  return { economics: {} };
}

// Check if a market is a multi-leg parlay
function isMultiLegMarket(market: any): boolean {
  const ticker = (market.ticker || "").toUpperCase();
  const title = market.title || "";

  if (ticker.includes("MULTIGAME") || ticker.includes("MVE") || ticker.includes("MULTILEG")) {
    return true;
  }
  if (title.startsWith("yes ") && title.includes(",yes ")) {
    return true;
  }
  if (market.mve_selected_legs && market.mve_selected_legs.length > 0) {
    return true;
  }

  return false;
}

// Filter markets for on-chain creation
function isValidMarket(market: any): boolean {
  // Must be active or initialized status
  if (market.status !== "active" && market.status !== "initialized") {
    return false;
  }

  // Skip multi-leg markets
  if (isMultiLegMarket(market)) {
    return false;
  }

  // Must have valid expiry in the future
  const expiry = new Date(market.expiration_time).getTime();
  if (expiry <= Date.now()) {
    return false;
  }

  return true;
}

async function main() {
  console.log("🚀 Syncing Kalshi markets to on-chain...\n");

  // Load existing registry if it exists
  let registry: MarketRegistry = {};
  if (fs.existsSync(REGISTRY_PATH)) {
    registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
    console.log(`📋 Loaded existing registry with ${Object.keys(registry).length} markets`);
  }

  // Fetch Kalshi markets from curated event series
  console.log("📡 Fetching Kalshi markets...");
  const kalshiMarkets = await fetchKalshiMarkets();
  console.log(`   Found ${kalshiMarkets.length} total markets`);

  // Filter valid markets
  const validMarkets = kalshiMarkets.filter(isValidMarket);
  console.log(`   ${validMarkets.length} valid markets after filtering\n`);

  // Check which markets need to be created
  const marketsToCreate = validMarkets.filter(m => !registry[m.ticker]);
  console.log(`📈 Markets to create: ${marketsToCreate.length}`);

  if (marketsToCreate.length === 0) {
    console.log("✅ All markets already synced!");
    return;
  }

  // Setup connection
  const connection = new Connection(clusterApiUrl("devnet"), "confirmed");

  // Load wallet
  const walletPath = process.env.ANCHOR_WALLET ||
    path.join(process.env.HOME!, ".config/solana/id.json");

  if (!fs.existsSync(walletPath)) {
    console.error("❌ Wallet not found at:", walletPath);
    process.exit(1);
  }

  const walletKeypair = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf8")))
  );

  console.log("\n📝 Using wallet:", walletKeypair.publicKey.toBase58());

  // Check balance
  const balance = await connection.getBalance(walletKeypair.publicKey);
  console.log("💰 Balance:", balance / anchor.web3.LAMPORTS_PER_SOL, "SOL");

  const estimatedCost = marketsToCreate.length * 0.01; // ~0.01 SOL per market
  if (balance < estimatedCost * anchor.web3.LAMPORTS_PER_SOL) {
    console.error(`❌ Insufficient balance. Need ~${estimatedCost.toFixed(2)} SOL for ${marketsToCreate.length} markets`);
    process.exit(1);
  }

  // Setup Anchor provider
  const wallet = new anchor.Wallet(walletKeypair);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });
  anchor.setProvider(provider);

  const program = new Program(idl, provider);

  // Get current market count
  const [configPda] = findConfigPda();
  let config: any;
  try {
    config = await (program.account as any).globalConfig.fetch(configPda);
  } catch (e) {
    console.error("❌ Protocol not initialized. Run initialize-devnet.ts first");
    process.exit(1);
  }

  let currentIndex = config.totalMarkets;
  console.log(`\n📊 Starting at market index: ${currentIndex}`);

  // Create markets
  let created = 0;
  let failed = 0;

  // Strip markdown from text
  const stripMarkdown = (text: string) => text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/_([^_]+)_/g, '$1');

  for (const kalshiMarket of marketsToCreate) {
    const ticker = kalshiMarket.ticker;
    const rawTitle = kalshiMarket.title || kalshiMarket.subtitle || ticker;
    const fullTitle = stripMarkdown(rawTitle);
    const expiryTimestamp = Math.floor(new Date(kalshiMarket.expiration_time).getTime() / 1000);
    const initialPrice = kalshiMarket.last_price || 50;

    // Truncate to fit on-chain constraints
    const marketId = ticker.substring(0, 32);  // Max 32 chars
    const title = fullTitle.substring(0, 48);  // Max 48 chars

    console.log(`\n[${created + failed + 1}/${marketsToCreate.length}] Creating: ${marketId}`);
    console.log(`   Title: ${title.substring(0, 45)}${title.length > 45 ? "..." : ""}`);

    const [marketPda] = findMarketPda(currentIndex);
    const [marketVaultPda] = findMarketVaultPda(currentIndex);

    try {
      const tx = await (program.methods as any)
        .createMarket({
          marketId,
          category: detectCategory(ticker),
          title,
          expiryTimestamp: new anchor.BN(expiryTimestamp),
          settlementDelay: new anchor.BN(3600),
          maxLeverageOverride: null,
          maxPositionSize: new anchor.BN(1000000 * 1e6),
          maxOpenInterest: new anchor.BN(10000000 * 1e6),
          initialPrice: new anchor.BN(initialPrice),
        })
        .accounts({
          authority: walletKeypair.publicKey,
          config: configPda,
          market: marketPda,
          marketVault: marketVaultPda,
          collateralMint: CIRCLE_USDC_MINT,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
          rent: SYSVAR_RENT_PUBKEY,
        })
        .signers([walletKeypair])
        .rpc();

      // Add to registry
      registry[ticker] = {
        marketIndex: currentIndex,
        marketPda: marketPda.toBase58(),
        title,
        expiryTimestamp,
        createdAt: new Date().toISOString(),
      };

      console.log(`   ✅ Created at index ${currentIndex} (TX: ${tx.slice(0, 8)}...)`);
      created++;
      currentIndex++;

      // Save registry after each successful creation
      fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2));

      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 500));

    } catch (e: any) {
      console.error(`   ❌ Failed: ${e.message}`);
      failed++;
    }
  }

  console.log("\n" + "=".repeat(50));
  console.log(`✅ Created: ${created} markets`);
  console.log(`❌ Failed: ${failed} markets`);
  console.log(`📋 Total in registry: ${Object.keys(registry).length} markets`);
  console.log(`📁 Registry saved to: ${REGISTRY_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
