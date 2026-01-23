import { NextRequest, NextResponse } from "next/server";

const KALSHI_API_URL = "https://api.elections.kalshi.com/trade-api/v2";

// Known event series that have single-outcome markets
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

// Fetch events from a series
async function fetchSeriesEvents(seriesTicker: string): Promise<any[]> {
  try {
    const response = await fetch(
      `${KALSHI_API_URL}/events?series_ticker=${seriesTicker}&limit=10`,
      {
        headers: { "Content-Type": "application/json" },
        next: { revalidate: 60 },
      }
    );
    if (!response.ok) return [];
    const data = await response.json();
    return data.events || [];
  } catch {
    return [];
  }
}

// Fetch markets from an event
async function fetchEventMarkets(eventTicker: string): Promise<any[]> {
  try {
    const response = await fetch(
      `${KALSHI_API_URL}/markets?event_ticker=${eventTicker}&limit=50`,
      {
        headers: { "Content-Type": "application/json" },
        next: { revalidate: 30 },
      }
    );
    if (!response.ok) return [];
    const data = await response.json();
    return data.markets || [];
  } catch {
    return [];
  }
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

// Strip markdown formatting from titles (e.g., **bold** -> bold)
function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')  // **bold** -> bold
    .replace(/\*([^*]+)\*/g, '$1')       // *italic* -> italic
    .replace(/__([^_]+)__/g, '$1')       // __bold__ -> bold
    .replace(/_([^_]+)_/g, '$1');        // _italic_ -> italic
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const limit = parseInt(searchParams.get("limit") || "100");

  try {
    // Fetch events from all known series in parallel
    const eventPromises = EVENT_SERIES.map(series => fetchSeriesEvents(series));
    const eventArrays = await Promise.all(eventPromises);
    const allEvents = eventArrays.flat();

    // Fetch markets from each event in parallel
    const marketPromises = allEvents.map(event => fetchEventMarkets(event.event_ticker));
    const marketArrays = await Promise.all(marketPromises);
    const allMarkets = marketArrays.flat();

    // Filter out multi-leg markets and only keep active ones
    const filteredMarkets = allMarkets.filter(m =>
      m.status === "active" && !isMultiLegMarket(m)
    );

    // Strip markdown from titles and clean up
    filteredMarkets.forEach(m => {
      if (m.title) m.title = stripMarkdown(m.title);
      if (m.subtitle) m.subtitle = stripMarkdown(m.subtitle);
    });

    // Dedupe by event_ticker - keep only highest volume market per event
    // This prevents showing multiple thresholds (e.g., GDP >1.5%, >2.5%, >3.5%)
    const eventMap = new Map<string, any>();
    for (const m of filteredMarkets) {
      const eventKey = m.event_ticker || m.ticker;
      const existing = eventMap.get(eventKey);
      if (!existing || (m.volume_24h || 0) > (existing.volume_24h || 0)) {
        eventMap.set(eventKey, m);
      }
    }
    const uniqueMarkets = Array.from(eventMap.values());

    // Sort by 24h volume (most active first)
    uniqueMarkets.sort((a, b) => (b.volume_24h || 0) - (a.volume_24h || 0));

    // Apply limit
    const limitedMarkets = uniqueMarkets.slice(0, limit);

    return NextResponse.json({
      markets: limitedMarkets,
      cursor: null,
    });
  } catch (error) {
    console.error("Failed to fetch markets:", error);
    return NextResponse.json(
      { error: "Failed to fetch markets" },
      { status: 500 }
    );
  }
}
