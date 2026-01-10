// Kalshi API client for frontend (uses local API routes to avoid CORS)

export interface KalshiMarket {
  ticker: string;
  event_ticker: string;
  title: string;
  subtitle: string;
  status: string;
  yes_bid: number;
  yes_ask: number;
  no_bid: number;
  no_ask: number;
  last_price: number;
  volume: number;
  volume_24h: number;
  open_interest: number;
  expiration_time: string;
  category?: string;
}

export interface KalshiMarketsResponse {
  markets: KalshiMarket[];
  cursor?: string;
}

export async function fetchKalshiMarkets(params?: {
  status?: string;
  limit?: number;
  cursor?: string;
}): Promise<KalshiMarketsResponse> {
  const searchParams = new URLSearchParams();
  if (params?.status) searchParams.set("status", params.status);
  if (params?.limit) searchParams.set("limit", params.limit.toString());
  if (params?.cursor) searchParams.set("cursor", params.cursor);

  const response = await fetch(`/api/markets?${searchParams.toString()}`);

  if (!response.ok) {
    throw new Error(`API error: ${response.status}`);
  }

  return response.json();
}

export async function fetchKalshiMarket(ticker: string): Promise<KalshiMarket> {
  const response = await fetch(`/api/markets/${encodeURIComponent(ticker)}`);

  if (!response.ok) {
    throw new Error(`API error: ${response.status}`);
  }

  const data = await response.json();
  return data.market;
}

// Check if this is a multi-leg/parlay market that should be filtered out
export function isMultiLegMarket(km: KalshiMarket): boolean {
  // Multi-leg markets have titles starting with "yes " repeated, or contain "MULTIGAME" in ticker
  const ticker = km.ticker?.toUpperCase() || "";
  const title = km.title || "";

  if (ticker.includes("MULTIGAME") || ticker.includes("MVE")) {
    return true;
  }

  // Check if title is just concatenated leg data
  if (title.startsWith("yes ") && title.includes(",yes ")) {
    return true;
  }

  return false;
}

// Map Kalshi market to our internal format
export function mapKalshiMarket(km: KalshiMarket) {
  // Determine category from ticker/event
  const category = detectCategory(km.event_ticker || km.ticker);

  // Calculate mark price (mid-price or last price)
  const markPrice = km.yes_bid && km.yes_ask
    ? Math.round((km.yes_bid + km.yes_ask) / 2)
    : km.last_price || 50;

  // Map Kalshi status to our status type
  const mapStatus = (s: string): "active" | "paused" | "expired" | "settled" => {
    if (s === "active") return "active";
    if (s === "settled" || s === "finalized") return "settled";
    if (s === "closed" || s === "expired") return "expired";
    return "paused";
  };

  // Clean up title - prefer subtitle if title looks like raw data
  let title = km.title || km.subtitle || km.ticker;

  // If title starts with "yes " it's likely raw leg data, try subtitle
  if (title.startsWith("yes ") && km.subtitle) {
    title = km.subtitle;
  }

  // If still no good title, try to create one from the ticker
  if (!title || title.startsWith("yes ")) {
    title = formatTickerAsTitle(km.ticker);
  }

  return {
    publicKey: km.ticker,
    marketIndex: 0,
    marketId: km.ticker,
    title,
    category,
    status: mapStatus(km.status),
    markPrice,
    lastPrice: km.last_price || markPrice,
    volume24h: km.volume_24h || km.volume || 0,
    openInterest: km.open_interest || 0,
    expiryTimestamp: new Date(km.expiration_time).getTime() / 1000,
    isSettled: km.status === "settled",
  };
}

// Convert ticker to readable title as fallback
function formatTickerAsTitle(ticker: string): string {
  if (!ticker) return "Unknown Market";

  // Remove common prefixes and clean up
  let clean = ticker
    .replace(/^KX/, "")
    .replace(/-\d+[A-Z]*$/, "") // Remove trailing IDs
    .replace(/-/g, " ")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2") // Split camelCase
    .replace(/([a-z])([A-Z])/g, "$1 $2");

  return clean || ticker;
}

function detectCategory(ticker: string): string {
  const t = ticker.toUpperCase();

  if (t.includes("FED") || t.includes("FOMC") || t.includes("RATE")) {
    return "FedRates";
  }
  if (t.includes("PRES") || t.includes("ELECTION") || t.includes("VOTE") || t.includes("DEM") || t.includes("REP")) {
    return "Election";
  }
  if (t.includes("BTC") || t.includes("ETH") || t.includes("CRYPTO") || t.includes("BITCOIN")) {
    return "Crypto";
  }
  if (t.includes("NFL") || t.includes("NBA") || t.includes("MLB") || t.includes("SPORT") || t.includes("SUPERBOWL")) {
    return "Sports";
  }
  if (t.includes("CPI") || t.includes("GDP") || t.includes("INFLATION") || t.includes("ECON")) {
    return "Economics";
  }
  if (t.includes("WEATHER") || t.includes("TEMP") || t.includes("HURRICANE")) {
    return "Weather";
  }

  return "Custom";
}
