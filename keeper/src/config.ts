import { PublicKey, Connection, Keypair } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
import dotenv from "dotenv";
import bs58 from "bs58";
import fs from "fs";
import path from "path";

dotenv.config();

// Program ID (deployed to devnet)
export const PROGRAM_ID = new PublicKey("C5aeAdDofqXDwf39wPz21DXajvgu993UeghATenu9xyN");

// Circle's official Solana devnet USDC mint
export const USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

// Treasury address
export const TREASURY_PUBKEY = new PublicKey("767wRBE91hf8iWZzuZvDjpvQiK4bJCCDwzvv82X1vkjX");

// PDA Seeds
export const GLOBAL_CONFIG_SEED = "global_config";
export const MARKET_SEED = "market";
export const MARKET_VAULT_SEED = "market_vault";
export const POSITION_SEED = "position";
export const INSURANCE_FUND_SEED = "insurance_fund";
export const INSURANCE_VAULT_SEED = "insurance_vault";

// Keeper configuration
export const KEEPER_CONFIG = {
  // RPC endpoint
  rpcEndpoint: process.env.RPC_ENDPOINT || "https://api.devnet.solana.com",
  
  // Polling intervals (in milliseconds)
  liquidationInterval: 10_000, // Check for liquidations every 10 seconds
  settlementInterval: 60_000, // Check for settlements every minute
  priceUpdateInterval: 30_000, // Update prices every 30 seconds
  
  // Kalshi API
  kalshiApiUrl: "https://api.elections.kalshi.com/trade-api/v2",
  
  // Minimum profit threshold for liquidation (in USDC base units)
  minLiquidationProfit: 100_000, // 0.1 USDC
  
  // Max positions to process per iteration
  maxPositionsPerBatch: 10,
  
  // Retry configuration
  maxRetries: 3,
  retryDelay: 1000,
};

// Load keeper wallet from environment or file
export function loadKeeperWallet(): Keypair {
  // Try loading from env var first (base58 encoded private key)
  if (process.env.KEEPER_PRIVATE_KEY) {
    const secretKey = bs58.decode(process.env.KEEPER_PRIVATE_KEY);
    return Keypair.fromSecretKey(secretKey);
  }
  
  // Try loading from file path
  if (process.env.KEEPER_KEYPAIR_PATH) {
    const keypairPath = process.env.KEEPER_KEYPAIR_PATH;
    const secretKey = JSON.parse(fs.readFileSync(keypairPath, "utf-8"));
    return Keypair.fromSecretKey(Uint8Array.from(secretKey));
  }
  
  // Try default Solana CLI location
  const defaultPath = path.join(
    process.env.HOME || "~",
    ".config/solana/id.json"
  );
  
  if (fs.existsSync(defaultPath)) {
    const secretKey = JSON.parse(fs.readFileSync(defaultPath, "utf-8"));
    return Keypair.fromSecretKey(Uint8Array.from(secretKey));
  }
  
  throw new Error(
    "No keeper wallet found. Set KEEPER_PRIVATE_KEY or KEEPER_KEYPAIR_PATH environment variable."
  );
}

// Get PDA functions
export function getGlobalConfigPDA(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(GLOBAL_CONFIG_SEED)],
    PROGRAM_ID
  );
}

export function getMarketPDA(marketIndex: number): [PublicKey, number] {
  const indexBuffer = Buffer.alloc(4);
  indexBuffer.writeUInt32LE(marketIndex);
  return PublicKey.findProgramAddressSync(
    [Buffer.from(MARKET_SEED), indexBuffer],
    PROGRAM_ID
  );
}

export function getMarketVaultPDA(marketIndex: number): [PublicKey, number] {
  const indexBuffer = Buffer.alloc(4);
  indexBuffer.writeUInt32LE(marketIndex);
  return PublicKey.findProgramAddressSync(
    [Buffer.from(MARKET_VAULT_SEED), indexBuffer],
    PROGRAM_ID
  );
}

export function getPositionPDA(market: PublicKey, owner: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(POSITION_SEED), market.toBuffer(), owner.toBuffer()],
    PROGRAM_ID
  );
}

export function getInsuranceFundPDA(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(INSURANCE_FUND_SEED)],
    PROGRAM_ID
  );
}

export function getInsuranceVaultPDA(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(INSURANCE_VAULT_SEED)],
    PROGRAM_ID
  );
}

// Load IDL
export function loadIDL(): any {
  const idlPath = path.join(__dirname, "../../app/src/lib/anchor/idl.json");
  
  if (fs.existsSync(idlPath)) {
    return JSON.parse(fs.readFileSync(idlPath, "utf-8"));
  }
  
  // Try alternative path
  const altPath = path.join(__dirname, "../../target/idl/prediction_perps.json");
  if (fs.existsSync(altPath)) {
    return JSON.parse(fs.readFileSync(altPath, "utf-8"));
  }
  
  throw new Error("IDL not found. Make sure to build the program first.");
}
