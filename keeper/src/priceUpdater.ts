import { Program } from "@coral-xyz/anchor";
import { PublicKey, Keypair } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import {
  getGlobalConfigPDA,
  KEEPER_CONFIG,
} from "./config";
import { Market, KalshiMarket } from "./types";

export class PriceUpdater {
  private program: Program;
  private keeper: Keypair;

  constructor(program: Program, keeper: Keypair) {
    this.program = program;
    this.keeper = keeper;
  }

  async initialize(): Promise<void> {
    console.log("PriceUpdater initialized");
  }

  async fetchAllMarkets(): Promise<Market[]> {
    try {
      const marketAccounts = await (this.program.account as any).market.all();
      return marketAccounts.map((acc: any) => this.parseMarket(acc));
    } catch (error) {
      console.error("Failed to fetch markets:", error);
      return [];
    }
  }

  async fetchKalshiPrice(ticker: string): Promise<number | null> {
    try {
      const response = await fetch(
        KEEPER_CONFIG.kalshiApiUrl + "/markets/" + encodeURIComponent(ticker)
      );
      if (!response.ok) return null;
      const data = await response.json() as { market: KalshiMarket };
      const market = data.market;

      // Calculate mid-price or use last price
      if (market.yes_bid && market.yes_ask) {
        return Math.round((market.yes_bid + market.yes_ask) / 2);
      }
      return market.last_price || null;
    } catch (error) {
      console.error("Failed to fetch Kalshi price for " + ticker + ":", error);
      return null;
    }
  }

  async updateMarkPrice(market: Market, newPrice: number): Promise<string | null> {
    try {
      const [configPDA] = getGlobalConfigPDA();

      const tx = await (this.program.methods as any)
        .updateMarkPrice(new BN(newPrice))
        .accounts({
          authority: this.keeper.publicKey,
          config: configPDA,
          market: market.publicKey,
        })
        .signers([this.keeper])
        .rpc();

      console.log("Updated price for " + market.marketId + ": " + market.markPrice + " -> " + newPrice);

      return tx;
    } catch (error: any) {
      console.error("Failed to update price for " + market.marketId + ":", error.message);
      return null;
    }
  }

  async runOnce(): Promise<{ updated: number }> {
    console.log("\n--- Updating prices ---");

    const markets = await this.fetchAllMarkets();
    const activeMarkets = markets.filter((m) => m.status === "active");
    console.log("Found " + activeMarkets.length + " active markets");

    let updated = 0;

    for (const market of activeMarkets) {
      if (!market.marketId) {
        console.log("Skipping market with no ID");
        continue;
      }

      const newPrice = await this.fetchKalshiPrice(market.marketId);
      if (newPrice === null) {
        console.log("Could not fetch price for " + market.marketId);
        continue;
      }

      // Only update if price changed significantly (more than 0.5%)
      const priceDiff = Math.abs(newPrice - market.markPrice);
      const pricePct = (priceDiff / market.markPrice) * 100;

      if (pricePct > 0.5 || priceDiff >= 1) {
        const tx = await this.updateMarkPrice(market, newPrice);
        if (tx) {
          updated++;
        }
      }

      await this.sleep(200);
    }

    return { updated };
  }

  private parseMarket(acc: any): Market {
    let marketId = "";
    if (acc.account.marketId) {
      if (typeof acc.account.marketId === "string") {
        marketId = acc.account.marketId;
      } else if (Array.isArray(acc.account.marketId) || acc.account.marketId instanceof Uint8Array) {
        // Decode byte array as UTF-8 string
        const bytes = Array.isArray(acc.account.marketId)
          ? new Uint8Array(acc.account.marketId)
          : acc.account.marketId;
        marketId = new TextDecoder().decode(bytes).replace(/\0/g, "").trim();
      } else if (acc.account.marketId.toString) {
        marketId = acc.account.marketId.toString().replace(/\0/g, "").trim();
      }
    }

    return {
      publicKey: acc.publicKey,
      marketIndex: acc.account.marketIndex || 0,
      marketId,
      status: this.parseMarketStatus(acc.account.status),
      markPrice: acc.account.markPrice?.toNumber?.() || acc.account.markPrice || 50,
      lastPrice: acc.account.lastPrice?.toNumber?.() || acc.account.lastPrice || 50,
      expiryTimestamp: acc.account.expiryTimestamp?.toNumber?.() || 0,
      settlementPrice: acc.account.settlementPrice?.toNumber?.() || null,
      totalLongSize: acc.account.totalLongSize?.toNumber?.() || 0,
      totalShortSize: acc.account.totalShortSize?.toNumber?.() || 0,
      openInterest: acc.account.openInterest?.toNumber?.() || 0,
    };
  }

  private parseMarketStatus(status: any): Market["status"] {
    if (status?.initializing) return "initializing";
    if (status?.active) return "active";
    if (status?.paused) return "paused";
    if (status?.expired) return "expired";
    if (status?.settling) return "settling";
    if (status?.settled) return "settled";
    return "active";
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
