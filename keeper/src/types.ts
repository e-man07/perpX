import { PublicKey } from "@solana/web3.js";

export interface Position {
  publicKey: PublicKey;
  owner: PublicKey;
  market: PublicKey;
  marketIndex: number;
  side: "long" | "short";
  size: number;
  entryPrice: number;
  leverage: number;
  collateral: number;
  unrealizedPnl: number;
  liquidationPrice: number;
  marginRatio: number;
  openedAt: number;
}

export interface Market {
  publicKey: PublicKey;
  marketIndex: number;
  marketId: string; // Kalshi ticker
  status: MarketStatus;
  markPrice: number;
  lastPrice: number;
  expiryTimestamp: number;
  settlementPrice: number | null;
  totalLongSize: number;
  totalShortSize: number;
  openInterest: number;
}

export type MarketStatus = 
  | "initializing"
  | "active"
  | "paused"
  | "expired"
  | "settling"
  | "settled";

export interface GlobalConfig {
  authority: PublicKey;
  collateralMint: PublicKey;
  maintenanceMarginBps: number;
  liquidationFeeBps: number;
  insuranceFundFeeBps: number;
  tradingFeeBps: number;
  maxLeverage: number;
  isPaused: boolean;
}

export interface InsuranceFund {
  publicKey: PublicKey;
  balance: number;
  totalDeposits: number;
  totalPayouts: number;
}

export interface LiquidationCandidate {
  position: Position;
  market: Market;
  currentMarginRatio: number;
  estimatedProfit: number;
}

export interface SettlementCandidate {
  market: Market;
  settlementPrice: number;
}

export interface KalshiMarket {
  ticker: string;
  yes_bid: number;
  yes_ask: number;
  last_price: number;
  status: string;
}

export interface KeeperStats {
  liquidationsExecuted: number;
  liquidationsProfit: number;
  settlementsExecuted: number;
  priceUpdatesExecuted: number;
  errors: number;
  startTime: number;
}
