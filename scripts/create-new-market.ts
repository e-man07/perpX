/**
 * Create a new on-chain market linked to a Kalshi market
 *
 * Run with: npx ts-node scripts/create-new-market.ts <KALSHI_TICKER>
 *
 * Example: npx ts-node scripts/create-new-market.ts KXBTC-25MAR28-B100000
 *
 * This will:
 * 1. Fetch the Kalshi market's expiry date
 * 2. Create an on-chain market with matching expiry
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

// Load IDL
const idlPath = path.join(__dirname, "../target/idl/prediction_perps.json");
const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));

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

// Fetch Kalshi market data
async function fetchKalshiMarket(ticker: string): Promise<any> {
  const response = await fetch(`${KALSHI_API_URL}/markets/${ticker}`);

  if (!response.ok) {
    throw new Error(`Failed to fetch Kalshi market: ${response.status} ${response.statusText}`);
  }

  const data: any = await response.json();
  return data.market;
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

  return { economics: {} }; // Default
}

async function main() {
  const kalshiTicker = process.argv[2];

  if (!kalshiTicker) {
    console.error("❌ Usage: npx ts-node scripts/create-new-market.ts <KALSHI_TICKER>");
    console.error("   Example: npx ts-node scripts/create-new-market.ts KXBTC-25MAR28-B100000");
    console.error("\n   Find tickers at: https://kalshi.com/markets");
    process.exit(1);
  }

  console.log("🚀 Creating on-chain market for Kalshi ticker:", kalshiTicker, "\n");

  // Fetch Kalshi market data
  console.log("📡 Fetching Kalshi market data...");
  let kalshiMarket: any;
  try {
    kalshiMarket = await fetchKalshiMarket(kalshiTicker);
    console.log("   Title:", kalshiMarket.title || kalshiMarket.subtitle);
    console.log("   Status:", kalshiMarket.status);
    console.log("   Last Price:", kalshiMarket.last_price, "¢");
    console.log("   Expiry:", kalshiMarket.expiration_time);
  } catch (e: any) {
    console.error("❌ Failed to fetch Kalshi market:", e.message);
    console.error("   Make sure the ticker is correct and the market exists.");
    process.exit(1);
  }

  // Parse expiry time
  const expiryTimestamp = Math.floor(new Date(kalshiMarket.expiration_time).getTime() / 1000);
  const now = Math.floor(Date.now() / 1000);

  if (expiryTimestamp <= now) {
    console.error("❌ Kalshi market has already expired!");
    console.error("   Expiry:", new Date(expiryTimestamp * 1000).toISOString());
    console.error("   Choose an active market with future expiry.");
    process.exit(1);
  }

  const daysUntilExpiry = Math.floor((expiryTimestamp - now) / 86400);
  console.log("   Days until expiry:", daysUntilExpiry);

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

  if (balance < 0.1 * anchor.web3.LAMPORTS_PER_SOL) {
    console.error("❌ Insufficient balance. Need at least 0.1 SOL");
    console.error("   Get devnet SOL: solana airdrop 2 --url devnet");
    process.exit(1);
  }

  // Setup Anchor provider
  const wallet = new anchor.Wallet(walletKeypair);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });
  anchor.setProvider(provider);

  const program = new Program(idl, provider);

  // Find config PDA and get current market count
  const [configPda] = findConfigPda();

  let config: any;
  try {
    config = await (program.account as any).globalConfig.fetch(configPda);
    console.log("📊 Current total markets:", config.totalMarkets);
  } catch (e) {
    console.error("❌ Protocol not initialized. Run initialize-devnet.ts first");
    process.exit(1);
  }

  // New market index
  const marketIndex = config.totalMarkets;
  console.log("\n📈 Creating market at index:", marketIndex);

  const [marketPda] = findMarketPda(marketIndex);
  const [marketVaultPda] = findMarketVaultPda(marketIndex);

  // Strip markdown from title
  const stripMarkdown = (text: string) => text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/_([^_]+)_/g, '$1');

  // Get market title - truncate to fit on-chain constraints
  const fullTitle = stripMarkdown(kalshiMarket.title || kalshiMarket.subtitle || kalshiTicker);
  const title = fullTitle.substring(0, 48);  // Max 48 chars on-chain
  const marketId = kalshiTicker.substring(0, 32);  // Max 32 chars on-chain
  const category = detectCategory(kalshiTicker);
  const initialPrice = kalshiMarket.last_price || 50;

  console.log("   Market ID:", marketId);
  console.log("   Title:", title.substring(0, 45) + (title.length > 45 ? "..." : ""));
  console.log("   Initial Price:", initialPrice, "¢");
  console.log("   Expiry:", new Date(expiryTimestamp * 1000).toISOString());

  try {
    const tx = await (program.methods as any)
      .createMarket({
        marketId,
        category,
        title,
        expiryTimestamp: new anchor.BN(expiryTimestamp),
        settlementDelay: new anchor.BN(3600), // 1 hour settlement delay
        maxLeverageOverride: null,
        maxPositionSize: new anchor.BN(1000000 * 1e6), // 1M USDC max position
        maxOpenInterest: new anchor.BN(10000000 * 1e6), // 10M USDC max OI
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

    console.log("\n✅ Market created successfully!");
    console.log("   TX:", tx);
    console.log("   Market Index:", marketIndex);
    console.log("   Market PDA:", marketPda.toBase58());
    console.log("   Kalshi Ticker:", kalshiTicker);
    console.log("   Expiry:", new Date(expiryTimestamp * 1000).toISOString());

    console.log("\n📝 Next steps:");
    console.log(`   1. Update app/.env.local: NEXT_PUBLIC_MARKET_INDEX=${marketIndex}`);
    console.log("   2. Restart your dev server");
    console.log(`   3. Navigate to: http://localhost:3000/trade/${kalshiTicker}`);

  } catch (e: any) {
    console.error("❌ Failed to create market:", e.message);
    if (e.logs) {
      console.error("   Logs:", e.logs.slice(-5).join("\n        "));
    }
    throw e;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
