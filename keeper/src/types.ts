import { PublicKey } from "@solana/web3.js";

// ============== DFlow Types ==============

export interface DFlowMarket {
  ticker: string;
  event_ticker: string;
  title: string;
  subtitle: string;
  status: "open" | "closed" | "settled";
  yes_price: number; // cents 0-100
  no_price: number;
  volume: number;
  open_interest: number;
  expiration_time: string; // ISO timestamp
  result?: "yes" | "no";
}

export interface DFlowOrderbook {
  ticker: string;
  yes_bids: DFlowOrderbookLevel[];
  no_bids: DFlowOrderbookLevel[];
  best_bid: number;
  best_ask: number;
  mid_price: number;
  timestamp: number;
}

export interface DFlowOrderbookLevel {
  price: number; // cents
  quantity: number;
}

export interface DFlowOutcomeMints {
  ticker: string;
  yes_mint: string; // PublicKey as string
  no_mint: string;
  clp_address: string;
}

export interface DFlowMarketsResponse {
  markets: DFlowMarket[];
  cursor?: string;
}

export interface DFlowEvent {
  event_ticker: string;
  title: string;
  subtitle?: string;
  category: string;
  status: "active" | "upcoming" | "settled";
  markets?: DFlowMarket[];
  expiration_time?: string;
  settlement_time?: string;
}

// ============== Kalshi Types ==============

export interface KalshiMarket {
  ticker: string;
  event_ticker: string;
  series_ticker: string;
  title: string;
  subtitle: string;
  status: "unopened" | "open" | "closed" | "settled";
  yes_bid: number;
  yes_ask: number;
  no_bid: number;
  no_ask: number;
  last_price: number;
  volume: number;
  open_interest: number;
  expiration_time: string;
  close_time: string;
  result?: "yes" | "no";
  category: string;
}

export interface KalshiOrderbook {
  ticker: string;
  yes: KalshiOrderbookLevel[];
  no: KalshiOrderbookLevel[];
}

export interface KalshiOrderbookLevel {
  price: number;
  quantity: number;
}

export interface KalshiMarketsResponse {
  markets: KalshiMarket[];
  cursor?: string;
}

export interface KalshiEvent {
  event_ticker: string;
  series_ticker: string;
  title: string;
  category: string;
  markets: KalshiMarket[];
}

// ============== Internal Types ==============

export interface MarketPrice {
  ticker: string;
  price: number; // cents 0-100
  source: "dflow" | "kalshi" | "combined";
  timestamp: number;
  confidence: "high" | "medium" | "low";
}

export interface SettlementResult {
  ticker: string;
  settled: boolean;
  result?: 0 | 100; // 0 = NO, 100 = YES
  settledAt?: number;
  source: "dflow" | "kalshi";
}

export interface OnChainMarket {
  publicKey: PublicKey;
  marketIndex: number;
  marketId: string;
  title: string;
  status: MarketStatus;
  markPrice: number;
  expiryTimestamp: number;
  isSettled: boolean;
  settlementPrice?: number;
}

export enum MarketStatus {
  Initializing = "initializing",
  Active = "active",
  Paused = "paused",
  Expired = "expired",
  Settling = "settling",
  Settled = "settled",
}

export interface OnChainPosition {
  publicKey: PublicKey;
  owner: PublicKey;
  market: PublicKey;
  side: "long" | "short";
  size: number;
  entryPrice: number;
  collateral: number;
  liquidationPrice: number;
  leverage: number;
}

export interface LiquidationCandidate {
  position: OnChainPosition;
  currentPrice: number;
  marginRatio: number;
  isLiquidatable: boolean;
}

// ============== Config Types ==============

export interface KeeperConfig {
  solanaRpcUrl: string;
  solanaWsUrl: string;
  programId: PublicKey;
  keeperKeypair: Uint8Array;
  dflowApiUrl: string;
  dflowApiKey?: string;
  dflowWsUrl: string;
  kalshiApiUrl: string;
  kalshiApiKey?: string;
  priceUpdateIntervalMs: number;
  settlementCheckIntervalMs: number;
  liquidationScanIntervalMs: number;
}
