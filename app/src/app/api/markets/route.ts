import { NextRequest, NextResponse } from "next/server";

const KALSHI_API_URL = "https://api.elections.kalshi.com/trade-api/v2";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const limit = searchParams.get("limit") || "100";
  const status = searchParams.get("status");
  const cursor = searchParams.get("cursor");

  const params = new URLSearchParams();
  params.set("limit", limit);
  if (status) params.set("status", status);
  if (cursor) params.set("cursor", cursor);

  try {
    const response = await fetch(`${KALSHI_API_URL}/markets?${params.toString()}`, {
      headers: {
        "Content-Type": "application/json",
      },
      next: { revalidate: 30 },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Kalshi API error: ${response.status}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error("Failed to fetch markets:", error);
    return NextResponse.json(
      { error: "Failed to fetch markets" },
      { status: 500 }
    );
  }
}
