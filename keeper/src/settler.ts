import { Program } from "@coral-xyz/anchor";
import { PublicKey, Keypair } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import {
  getGlobalConfigPDA,
  KEEPER_CONFIG,
} from "./config";
import { Market, SettlementCandidate, KalshiMarket } from "./types";

export class Settler {
  private program: Program;
  private keeper: Keypair;

  constructor(program: Program, keeper: Keypair) {
    this.program = program;
    this.keeper = keeper;
  }

  async initialize(): Promise<void> {
    console.log("Settler initialized");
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

  async fetchKalshiMarketStatus(ticker: string): Promise<KalshiMarket | null> {
    try {
      const response = await fetch(
        KEEPER_CONFIG.kalshiApiUrl + "/markets/" + encodeURIComponent(ticker)
      );
      if (!response.ok) return null;
      const data = await response.json() as { market: KalshiMarket };
      return data.market;
    } catch (error) {
      console.error("Failed to fetch Kalshi market:", error);
      return null;
    }
  }

  async findSettlementCandidates(): Promise<SettlementCandidate[]> {
    const markets = await this.fetchAllMarkets();
    const candidates: SettlementCandidate[] = [];
    const now = Math.floor(Date.now() / 1000);

    for (const market of markets) {
      // Skip already settled markets
      if (market.status === "settled") continue;

      // Check if market is expired
      if (market.expiryTimestamp > 0 && market.expiryTimestamp <= now) {
        // Fetch settlement price from Kalshi
        const kalshiMarket = await this.fetchKalshiMarketStatus(market.marketId);

        if (kalshiMarket && kalshiMarket.status === "settled") {
          // Kalshi market is settled, get the result
          // In Kalshi, settled markets have result = "yes" or "no"
          // yes = 100, no = 0
          const settlementPrice = kalshiMarket.last_price === 100 ? 100 : 0;

          candidates.push({
            market,
            settlementPrice,
          });
        } else if (market.status === "expired" || market.status === "settling") {
          // Market is expired but Kalshi hasn't settled yet
          // We can still settle if we have a clear outcome
          console.log("Market " + market.marketId + " expired but waiting for Kalshi settlement");
        }
      }
    }

    return candidates;
  }

  async settleMarket(candidate: SettlementCandidate): Promise<string | null> {
    try {
      const [configPDA] = getGlobalConfigPDA();

      const tx = await (this.program.methods as any)
        .settleMarket(new BN(candidate.settlementPrice))
        .accounts({
          authority: this.keeper.publicKey,
          config: configPDA,
          market: candidate.market.publicKey,
        })
        .signers([this.keeper])
        .rpc();

      console.log("Settled market " + candidate.market.marketId);
      console.log("  Settlement price: " + candidate.settlementPrice);
      console.log("  TX: " + tx);

      return tx;
    } catch (error: any) {
      console.error("Failed to settle market " + candidate.market.marketId + ":", error.message);
      return null;
    }
  }

  async runOnce(): Promise<{ executed: number }> {
    console.log("\n--- Checking for settlements ---");

    const candidates = await this.findSettlementCandidates();
    console.log("Found " + candidates.length + " markets to settle");

    let executed = 0;

    for (const candidate of candidates) {
      const tx = await this.settleMarket(candidate);
      if (tx) {
        executed++;
      }
      await this.sleep(500);
    }

    return { executed };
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
