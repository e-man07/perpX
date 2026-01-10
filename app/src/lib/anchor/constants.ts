import { PublicKey } from "@solana/web3.js";

// Program ID (deployed to devnet)
export const PROGRAM_ID = new PublicKey("92VwvmAhkWUoHypddaPpJKRLuMKwLAJfmDq2fAuMzubk");

// Devnet USDC mint (use real USDC mint for mainnet)
export const USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

// PDA Seeds
export const GLOBAL_CONFIG_SEED = "global_config";
export const MARKET_SEED = "market";
export const MARKET_VAULT_SEED = "market_vault";
export const POSITION_SEED = "position";
export const INSURANCE_FUND_SEED = "insurance_fund";

// Derive PDAs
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

// Network configuration
export const NETWORK = "devnet";
export const RPC_ENDPOINT = "https://api.devnet.solana.com";
