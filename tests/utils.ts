import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { PredictionPerps } from "../target/types/prediction_perps";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createMint,
  createAccount,
  mintTo,
  getAccount,
} from "@solana/spl-token";

export interface TestContext {
  provider: anchor.AnchorProvider;
  program: Program<PredictionPerps>;
  authority: Keypair;
  treasury: Keypair;
  collateralMint: PublicKey;
  configPda: PublicKey;
  configBump: number;
  insuranceFundPda: PublicKey;
  insuranceFundBump: number;
  insuranceVaultPda: PublicKey;
  insuranceVaultBump: number;
}

export interface MarketContext {
  marketPda: PublicKey;
  marketBump: number;
  marketVaultPda: PublicKey;
  marketVaultBump: number;
  marketIndex: number;
}

export interface UserContext {
  user: Keypair;
  userCollateralAccount: PublicKey;
}

// Protocol parameters for testing
export const DEFAULT_PROTOCOL_PARAMS = {
  takerFeeBps: 10, // 0.1%
  makerFeeBps: -5, // -0.05% (rebate)
  liquidationFeeBps: 500, // 5%
  insuranceFundFeeBps: 1000, // 10%
  maxLeverage: 40,
  initialMarginBps: 250, // 2.5%
  maintenanceMarginBps: 125, // 1.25%
  liquidationThresholdBps: 100, // 1%
};

// Find PDAs
export function findConfigPda(programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("global_config")],
    programId
  );
}

export function findInsuranceFundPda(programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("insurance_fund")],
    programId
  );
}

export function findInsuranceVaultPda(programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("insurance_vault")],
    programId
  );
}

export function findMarketPda(
  programId: PublicKey,
  marketIndex: number
): [PublicKey, number] {
  const indexBuffer = Buffer.alloc(4);
  indexBuffer.writeUInt32LE(marketIndex);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("market"), indexBuffer],
    programId
  );
}

export function findMarketVaultPda(
  programId: PublicKey,
  marketIndex: number
): [PublicKey, number] {
  const indexBuffer = Buffer.alloc(4);
  indexBuffer.writeUInt32LE(marketIndex);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("market_vault"), indexBuffer],
    programId
  );
}

export function findPositionPda(
  programId: PublicKey,
  market: PublicKey,
  owner: PublicKey
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("position"), market.toBuffer(), owner.toBuffer()],
    programId
  );
}

// Initialize test context
export async function initializeTestContext(
  provider: anchor.AnchorProvider,
  program: Program<PredictionPerps>
): Promise<TestContext> {
  const authority = Keypair.generate();
  const treasury = Keypair.generate();

  // Airdrop SOL to authority
  const signature = await provider.connection.requestAirdrop(
    authority.publicKey,
    10 * anchor.web3.LAMPORTS_PER_SOL
  );
  await provider.connection.confirmTransaction(signature);

  // Create collateral mint (USDC-like, 6 decimals)
  const collateralMint = await createMint(
    provider.connection,
    authority,
    authority.publicKey,
    null,
    6
  );

  // Find PDAs
  const [configPda, configBump] = findConfigPda(program.programId);
  const [insuranceFundPda, insuranceFundBump] = findInsuranceFundPda(
    program.programId
  );
  const [insuranceVaultPda, insuranceVaultBump] = findInsuranceVaultPda(
    program.programId
  );

  return {
    provider,
    program,
    authority,
    treasury,
    collateralMint,
    configPda,
    configBump,
    insuranceFundPda,
    insuranceFundBump,
    insuranceVaultPda,
    insuranceVaultBump,
  };
}

// Initialize protocol (both steps)
export async function initializeProtocol(
  ctx: TestContext,
  params = DEFAULT_PROTOCOL_PARAMS
): Promise<void> {
  // Step 1: Initialize config
  await ctx.program.methods
    .initializeConfig({
      takerFeeBps: params.takerFeeBps,
      makerFeeBps: params.makerFeeBps,
      liquidationFeeBps: params.liquidationFeeBps,
      insuranceFundFeeBps: params.insuranceFundFeeBps,
      maxLeverage: params.maxLeverage,
      initialMarginBps: params.initialMarginBps,
      maintenanceMarginBps: params.maintenanceMarginBps,
      liquidationThresholdBps: params.liquidationThresholdBps,
    })
    .accounts({
      authority: ctx.authority.publicKey,
      config: ctx.configPda,
      treasury: ctx.treasury.publicKey,
      collateralMint: ctx.collateralMint,
      systemProgram: SystemProgram.programId,
    })
    .signers([ctx.authority])
    .rpc();

  // Step 2: Initialize insurance fund
  await ctx.program.methods
    .initializeInsuranceFund()
    .accounts({
      authority: ctx.authority.publicKey,
      config: ctx.configPda,
      insuranceFund: ctx.insuranceFundPda,
      insuranceVault: ctx.insuranceVaultPda,
      collateralMint: ctx.collateralMint,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .signers([ctx.authority])
    .rpc();
}

// Create a market
export async function createMarket(
  ctx: TestContext,
  params: {
    marketId: string;
    category: any;
    title: string;
    expiryTimestamp: number;
    settlementDelay: number;
    maxLeverageOverride: number | null;
    maxPositionSize: anchor.BN;
    maxOpenInterest: anchor.BN;
    initialPrice: anchor.BN;
  }
): Promise<MarketContext> {
  // Get current market count from config
  const config = await ctx.program.account.globalConfig.fetch(ctx.configPda);
  const marketIndex = config.totalMarkets;

  const [marketPda, marketBump] = findMarketPda(ctx.program.programId, marketIndex);
  const [marketVaultPda, marketVaultBump] = findMarketVaultPda(
    ctx.program.programId,
    marketIndex
  );

  await ctx.program.methods
    .createMarket({
      marketId: params.marketId,
      category: params.category,
      title: params.title,
      expiryTimestamp: new anchor.BN(params.expiryTimestamp),
      settlementDelay: new anchor.BN(params.settlementDelay),
      maxLeverageOverride: params.maxLeverageOverride,
      maxPositionSize: params.maxPositionSize,
      maxOpenInterest: params.maxOpenInterest,
      initialPrice: params.initialPrice,
    })
    .accounts({
      authority: ctx.authority.publicKey,
      config: ctx.configPda,
      market: marketPda,
      marketVault: marketVaultPda,
      collateralMint: ctx.collateralMint,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .signers([ctx.authority])
    .rpc();

  return {
    marketPda,
    marketBump,
    marketVaultPda,
    marketVaultBump,
    marketIndex,
  };
}

// Create a user with funded collateral account
export async function createUser(
  ctx: TestContext,
  initialCollateral: anchor.BN
): Promise<UserContext> {
  const user = Keypair.generate();

  // Airdrop SOL
  const signature = await ctx.provider.connection.requestAirdrop(
    user.publicKey,
    2 * anchor.web3.LAMPORTS_PER_SOL
  );
  await ctx.provider.connection.confirmTransaction(signature);

  // Create collateral token account
  const userCollateralAccount = await createAccount(
    ctx.provider.connection,
    user,
    ctx.collateralMint,
    user.publicKey
  );

  // Mint collateral to user
  if (initialCollateral.gt(new anchor.BN(0))) {
    await mintTo(
      ctx.provider.connection,
      ctx.authority,
      ctx.collateralMint,
      userCollateralAccount,
      ctx.authority,
      initialCollateral.toNumber()
    );
  }

  return {
    user,
    userCollateralAccount,
  };
}

// Get token account balance
export async function getTokenBalance(
  provider: anchor.AnchorProvider,
  tokenAccount: PublicKey
): Promise<anchor.BN> {
  const account = await getAccount(provider.connection, tokenAccount);
  return new anchor.BN(account.amount.toString());
}

// Calculate expected liquidation price
export function calcLiquidationPrice(
  side: "long" | "short",
  entryPrice: number,
  collateral: number,
  size: number,
  maintenanceMarginBps: number
): number {
  const maintFactor = maintenanceMarginBps / 10000;

  if (side === "long") {
    // liq_price = (entry * size - collateral * 100) / (size * (1 - maint))
    const numerator = entryPrice * size - collateral * 100;
    const denominator = size * (1 - maintFactor);
    return Math.floor(numerator / denominator);
  } else {
    // liq_price = (entry * size + collateral * 100) / (size * (1 + maint))
    const numerator = entryPrice * size + collateral * 100;
    const denominator = size * (1 + maintFactor);
    return Math.ceil(numerator / denominator);
  }
}

// Calculate PnL
export function calcPnl(
  side: "long" | "short",
  size: number,
  entryPrice: number,
  currentPrice: number
): number {
  const priceDiff = currentPrice - entryPrice;
  const rawPnl = (priceDiff * size) / 100;

  return side === "long" ? rawPnl : -rawPnl;
}

// Sleep helper
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
