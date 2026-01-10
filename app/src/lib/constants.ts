import { PublicKey } from "@solana/web3.js";

// Program ID deployed to devnet
export const PROGRAM_ID = new PublicKey(
  "92VwvmAhkWUoHypddaPpJKRLuMKwLAJfmDq2fAuMzubk"
);

// RPC endpoints
export const RPC_ENDPOINT = process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
export const WS_ENDPOINT = process.env.NEXT_PUBLIC_WS_URL || "wss://api.devnet.solana.com";

// API endpoints
export const KALSHI_API_URL = "https://api.elections.kalshi.com/trade-api/v2";

// Market categories for display
export const MARKET_CATEGORIES = {
  FedRates: { label: "Fed Rates", color: "bg-blue-500" },
  Election: { label: "Elections", color: "bg-red-500" },
  Crypto: { label: "Crypto", color: "bg-yellow-500" },
  Sports: { label: "Sports", color: "bg-green-500" },
  Economics: { label: "Economics", color: "bg-purple-500" },
  Weather: { label: "Weather", color: "bg-cyan-500" },
  Custom: { label: "Other", color: "bg-gray-500" },
} as const;

// Trading constants
export const MAX_LEVERAGE = 40;
export const MIN_LEVERAGE = 1;
export const DEFAULT_LEVERAGE = 5;

// Margin requirements (basis points)
export const INITIAL_MARGIN_BPS = 250; // 2.5%
export const MAINTENANCE_MARGIN_BPS = 125; // 1.25%

// Collateral token (USDC on devnet)
export const COLLATERAL_DECIMALS = 6;
export const COLLATERAL_SYMBOL = "USDC";

// Price format (0-100 cents)
export const formatPrice = (price: number): string => {
  return `${price}¢`;
};

export const formatDollars = (cents: number): string => {
  return `$${(cents / 100).toFixed(2)}`;
};

export const formatPercent = (bps: number): string => {
  return `${(bps / 100).toFixed(2)}%`;
};
