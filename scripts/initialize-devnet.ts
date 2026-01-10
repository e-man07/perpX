/**
 * Initialize the Prediction Perps protocol on Devnet
 *
 * Run with: npx ts-node scripts/initialize-devnet.ts
 *
 * Make sure you have:
 * 1. A funded wallet (with SOL for tx fees)
 * 2. The wallet keypair at ~/.config/solana/id.json or specify ANCHOR_WALLET env var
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

// Load IDL
const idlPath = path.join(__dirname, "../target/idl/prediction_perps.json");
const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));

// Protocol parameters
const PROTOCOL_PARAMS = {
  takerFeeBps: 10,           // 0.1%
  makerFeeBps: -5,           // -0.05% rebate
  liquidationFeeBps: 500,    // 5%
  insuranceFundFeeBps: 1000, // 10%
  maxLeverage: 40,
  initialMarginBps: 250,     // 2.5%
  maintenanceMarginBps: 125, // 1.25%
  liquidationThresholdBps: 100, // 1%
};

// PDA helpers
function findConfigPda(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("global_config")],
    PROGRAM_ID
  );
}

function findInsuranceFundPda(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("insurance_fund")],
    PROGRAM_ID
  );
}

function findInsuranceVaultPda(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("insurance_vault")],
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

async function main() {
  console.log("🚀 Initializing Prediction Perps on Devnet...\n");

  // Setup connection
  const connection = new Connection(clusterApiUrl("devnet"), "confirmed");

  // Load wallet from default location or ANCHOR_WALLET env
  const walletPath = process.env.ANCHOR_WALLET ||
    path.join(process.env.HOME!, ".config/solana/id.json");

  if (!fs.existsSync(walletPath)) {
    console.error("❌ Wallet not found at:", walletPath);
    console.error("   Create one with: solana-keygen new");
    process.exit(1);
  }

  const walletKeypair = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf8")))
  );

  console.log("📝 Using wallet:", walletKeypair.publicKey.toBase58());

  // Check balance
  const balance = await connection.getBalance(walletKeypair.publicKey);
  console.log("💰 Wallet balance:", balance / anchor.web3.LAMPORTS_PER_SOL, "SOL");

  if (balance < 0.5 * anchor.web3.LAMPORTS_PER_SOL) {
    console.error("❌ Insufficient balance. Need at least 0.5 SOL");
    console.error("   Get devnet SOL: solana airdrop 2 --url devnet");
    process.exit(1);
  }

  // Setup Anchor provider
  const wallet = new anchor.Wallet(walletKeypair);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });
  anchor.setProvider(provider);

  // Create program instance
  const program = new Program(idl, provider);

  // Find PDAs
  const [configPda] = findConfigPda();
  const [insuranceFundPda] = findInsuranceFundPda();
  const [insuranceVaultPda] = findInsuranceVaultPda();

  console.log("\n📍 PDAs:");
  console.log("   Config:", configPda.toBase58());
  console.log("   Insurance Fund:", insuranceFundPda.toBase58());
  console.log("   Insurance Vault:", insuranceVaultPda.toBase58());

  // Check if already initialized
  try {
    const configAccount = await connection.getAccountInfo(configPda);
    if (configAccount) {
      console.log("\n✅ Protocol already initialized!");
      const config = await (program.account as any).globalConfig.fetch(configPda);
      console.log("   Total markets:", config.totalMarkets);
      console.log("   Max leverage:", config.maxLeverage);
      console.log("   Collateral mint:", config.collateralMint.toBase58());
      return;
    }
  } catch (e) {
    // Not initialized, continue
  }

  // Use Circle's official Solana devnet USDC
  console.log("\n🏦 Using Circle's devnet USDC as collateral...");
  const collateralMint = CIRCLE_USDC_MINT;
  console.log("   Collateral mint:", collateralMint.toBase58());

  // Treasury account (can be same as authority for testing)
  const treasury = walletKeypair.publicKey;

  // Step 1: Initialize Config
  console.log("\n📋 Step 1: Initializing global config...");
  try {
    const tx1 = await (program.methods as any)
      .initializeConfig(PROTOCOL_PARAMS)
      .accounts({
        authority: walletKeypair.publicKey,
        config: configPda,
        treasury: treasury,
        collateralMint: collateralMint,
        systemProgram: SystemProgram.programId,
      })
      .signers([walletKeypair])
      .rpc();

    console.log("   ✅ Config initialized! TX:", tx1);
  } catch (e: any) {
    console.error("   ❌ Failed to initialize config:", e.message);
    throw e;
  }

  // Step 2: Initialize Insurance Fund
  console.log("\n🛡️  Step 2: Initializing insurance fund...");
  try {
    const tx2 = await (program.methods as any)
      .initializeInsuranceFund()
      .accounts({
        authority: walletKeypair.publicKey,
        config: configPda,
        insuranceFund: insuranceFundPda,
        insuranceVault: insuranceVaultPda,
        collateralMint: collateralMint,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .signers([walletKeypair])
      .rpc();

    console.log("   ✅ Insurance fund initialized! TX:", tx2);
  } catch (e: any) {
    console.error("   ❌ Failed to initialize insurance fund:", e.message);
    throw e;
  }

  // Step 3: Create a test market
  console.log("\n📈 Step 3: Creating test market...");
  const marketIndex = 0;
  const [marketPda] = findMarketPda(marketIndex);
  const [marketVaultPda] = findMarketVaultPda(marketIndex);

  // Market expires in 7 days
  const expiryTimestamp = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;

  try {
    const tx3 = await (program.methods as any)
      .createMarket({
        marketId: "TEST-MARKET-001",
        category: { economics: {} }, // Using economics category
        title: "Test Prediction Market",
        expiryTimestamp: new anchor.BN(expiryTimestamp),
        settlementDelay: new anchor.BN(3600), // 1 hour settlement delay
        maxLeverageOverride: null,
        maxPositionSize: new anchor.BN(1000000 * 1e6), // 1M USDC max position
        maxOpenInterest: new anchor.BN(10000000 * 1e6), // 10M USDC max OI
        initialPrice: new anchor.BN(50), // Start at 50 cents
      })
      .accounts({
        authority: walletKeypair.publicKey,
        config: configPda,
        market: marketPda,
        marketVault: marketVaultPda,
        collateralMint: collateralMint,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .signers([walletKeypair])
      .rpc();

    console.log("   ✅ Market created! TX:", tx3);
    console.log("   Market PDA:", marketPda.toBase58());
  } catch (e: any) {
    console.error("   ❌ Failed to create market:", e.message);
    throw e;
  }

  console.log("\n✅ Protocol initialization complete!");
  console.log("\n📝 Important addresses:");
  console.log("   PROGRAM_ID:", PROGRAM_ID.toBase58());
  console.log("   COLLATERAL_MINT (Circle devnet USDC):", collateralMint.toBase58());
  console.log("   CONFIG_PDA:", configPda.toBase58());
  console.log("\n💡 Get devnet USDC from the Circle faucet:");
  console.log("   https://faucet.circle.com/");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
