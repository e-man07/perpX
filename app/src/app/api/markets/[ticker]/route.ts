import { NextRequest, NextResponse } from "next/server";

const KALSHI_API_URL = "https://api.elections.kalshi.com/trade-api/v2";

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
    return NextResponse.json(data);
  } catch (error) {
    console.error("Failed to fetch market:", error);
    return NextResponse.json(
      { error: "Failed to fetch market" },
      { status: 500 }
    );
  }
}
