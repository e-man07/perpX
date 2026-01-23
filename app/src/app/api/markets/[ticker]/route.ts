import { NextRequest, NextResponse } from "next/server";

const KALSHI_API_URL = "https://api.elections.kalshi.com/trade-api/v2";

// Strip markdown formatting from titles (e.g., **bold** -> bold)
function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')  // **bold** -> bold
    .replace(/\*([^*]+)\*/g, '$1')       // *italic* -> italic
    .replace(/__([^_]+)__/g, '$1')       // __bold__ -> bold
    .replace(/_([^_]+)_/g, '$1');        // _italic_ -> italic
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await params;

  try {
    const response = await fetch(`${KALSHI_API_URL}/markets/${ticker}`, {
      headers: {
        "Content-Type": "application/json",
      },
      next: { revalidate: 10 },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Market not found: ${response.status}` },
        { status: response.status }
      );
    }

    const data = await response.json();

    // Strip markdown from title and subtitle
    if (data.market) {
      if (data.market.title) data.market.title = stripMarkdown(data.market.title);
      if (data.market.subtitle) data.market.subtitle = stripMarkdown(data.market.subtitle);
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error("Failed to fetch market:", error);
    return NextResponse.json(
      { error: "Failed to fetch market" },
      { status: 500 }
    );
  }
}
