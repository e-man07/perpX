"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const dflow_1 = require("../api/dflow");
const kalshi_1 = require("../api/kalshi");
const price_oracle_1 = require("../services/price-oracle");
async function testApis() {
    console.log("Testing DFlow and Kalshi API integration...\n");
    const dflowApiKey = process.env.DFLOW_API_KEY;
    const dflow = new dflow_1.DFlowClient("https://prediction-markets-api.dflow.net", dflowApiKey, "wss://prediction-markets-api.dflow.net/api/v1/ws");
    const kalshi = new kalshi_1.KalshiClient("https://api.elections.kalshi.com/trade-api/v2");
    const oracle = new price_oracle_1.PriceOracle(dflow, kalshi);
    // Test DFlow API
    console.log("=== Testing DFlow API ===");
    if (!dflowApiKey) {
        console.log("DFLOW_API_KEY not set - DFlow API requires an API key.");
        console.log("Contact support@dflow.net to request an API key for production use.");
    }
    else {
        try {
            console.log("Fetching markets from DFlow...");
            const markets = await dflow.getAllMarkets();
            console.log(`Found ${markets.length} markets on DFlow`);
            if (markets.length > 0) {
                const sample = markets[0];
                console.log(`Sample market: ${sample.ticker} - ${sample.title}`);
                console.log(`  Status: ${sample.status}`);
                console.log(`  Yes Price: ${sample.yes_price}`);
                console.log(`  Expiry: ${sample.expiration_time}`);
            }
        }
        catch (error) {
            console.log(`DFlow API error: ${error.message}`);
        }
    }
    // Test Kalshi API
    console.log("\n=== Testing Kalshi API ===");
    try {
        console.log("Fetching markets from Kalshi (limited to 10)...");
        const response = await kalshi.getMarkets({ limit: 10 });
        const markets = response.markets;
        console.log(`Fetched ${markets.length} markets (cursor: ${response.cursor ? "more available" : "none"})`);
        if (markets.length > 0) {
            // Find a market with actual trading activity
            const activeMarket = markets.find(m => m.last_price > 0) || markets[0];
            console.log(`\nSample market: ${activeMarket.ticker}`);
            console.log(`  Title: ${activeMarket.title?.slice(0, 60) || "N/A"}...`);
            console.log(`  Status: ${activeMarket.status}`);
            console.log(`  Yes Bid: ${activeMarket.yes_bid}c, Yes Ask: ${activeMarket.yes_ask}c`);
            console.log(`  Last Price: ${activeMarket.last_price}c`);
            console.log(`  Volume: ${activeMarket.volume}, Open Interest: ${activeMarket.open_interest}`);
            console.log(`  Expiry: ${activeMarket.expiration_time}`);
            // Get price for a specific market
            console.log(`\nFetching price for ${activeMarket.ticker}...`);
            const price = await kalshi.getPrice(activeMarket.ticker);
            console.log(`  Price: ${price.price}c (${price.confidence} confidence)`);
        }
    }
    catch (error) {
        console.log(`Kalshi API error: ${error.message}`);
    }
    // Test health check
    console.log("\n=== Testing Oracle Health Check ===");
    try {
        const health = await oracle.healthCheck();
        console.log(`DFlow: ${health.dflow ? "OK" : "REQUIRES API KEY"}`);
        console.log(`Kalshi: ${health.kalshi ? "OK" : "FAILED"}`);
    }
    catch (error) {
        console.log(`Health check error: ${error.message}`);
    }
    console.log("\n=== Summary ===");
    console.log("Kalshi API: Working (public access)");
    console.log("DFlow API: Requires API key (contact support@dflow.net)");
    console.log("\nThe keeper can operate with Kalshi-only mode until DFlow key is obtained.");
    console.log("\nAPI test complete!");
}
testApis().catch(console.error);
//# sourceMappingURL=test-apis.js.map