/**
 * Mint test USDC to a wallet on Devnet
 *
 * Run with: npx ts-node scripts/mint-test-usdc.ts <wallet_address> [amount]
 *
 * Examples:
 *   npx ts-node scripts/mint-test-usdc.ts 767wRBE91hf8iWZzuZvDjpvQiK4bJCCDwzvv82X1vkjX 1000
 *   npx ts-node scripts/mint-test-usdc.ts <your_phantom_address> 1000
 */

import {
  PublicKey,
  Keypair,
  Connection,
  clusterApiUrl
} from "@solana/web3.js";
import {
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

// Circle's official Solana devnet USDC mint
// NOTE: You cannot mint Circle's USDC - use the faucet at https://faucet.circle.com/
const USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

async function main() {
  const args = process.argv.slice(2);

  if (args.length < 1) {
    console.log("Usage: npx ts-node scripts/mint-test-usdc.ts <wallet_address> [amount]");
    console.log("\nExample: npx ts-node scripts/mint-test-usdc.ts 767wRBE91hf8iWZzuZvDjpvQiK4bJCCDwzvv82X1vkjX 1000");
    process.exit(1);
  }

  const recipientAddress = args[0];
  const amount = parseFloat(args[1] || "1000"); // Default 1000 USDC

  console.log("💸 Minting Test USDC on Devnet...\n");

  // Setup connection
  const connection = new Connection(clusterApiUrl("devnet"), "confirmed");

  // Load mint authority (same wallet that created the mint)
  const walletPath = process.env.ANCHOR_WALLET ||
    path.join(process.env.HOME!, ".config/solana/id.json");

  if (!fs.existsSync(walletPath)) {
    console.error("❌ Mint authority wallet not found at:", walletPath);
    process.exit(1);
  }

  const mintAuthority = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf8")))
  );

  console.log("🔑 Mint authority:", mintAuthority.publicKey.toBase58());

  // Parse recipient
  let recipient: PublicKey;
  try {
    recipient = new PublicKey(recipientAddress);
  } catch (e) {
    console.error("❌ Invalid recipient address:", recipientAddress);
    process.exit(1);
  }

  console.log("📬 Recipient:", recipient.toBase58());
  console.log("💰 Amount:", amount, "USDC");

  // Get or create recipient's token account
  console.log("\n📦 Getting/creating token account...");
  const recipientTokenAccount = await getOrCreateAssociatedTokenAccount(
    connection,
    mintAuthority,
    USDC_MINT,
    recipient
  );

  console.log("   Token account:", recipientTokenAccount.address.toBase58());

  // Mint tokens (amount * 10^6 for 6 decimals)
  const mintAmount = BigInt(Math.floor(amount * 1_000_000));

  console.log("\n🪙 Minting tokens...");
  const tx = await mintTo(
    connection,
    mintAuthority,
    USDC_MINT,
    recipientTokenAccount.address,
    mintAuthority,
    mintAmount
  );

  console.log("   ✅ Minted! TX:", tx);
  console.log(`\n✅ Successfully minted ${amount} test USDC to ${recipient.toBase58()}`);
  console.log("\n💡 You can now use this USDC to open positions on Prediction Perps!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
