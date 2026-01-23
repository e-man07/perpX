# perpX

<p align="center">
  <img src="app/public/perpx-logo.png" alt="perpX Logo" width="300" />
</p>

<p align="center">
  <strong>Leveraged Prediction Markets on Solana</strong>
</p>

<p align="center">
  Trade prediction markets with up to 40x leverage. Long or short any outcome with forced expiry, no funding rates, and real Kalshi market integration.
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#getting-started">Getting Started</a> •
  <a href="#deployment">Deployment</a> •
  <a href="#scripts">Scripts</a>
</p>

---

## Features

- **Leveraged Trading**: Trade with up to 40x leverage on prediction market outcomes
- **Long & Short**: Go long (YES) or short (NO) on any prediction market
- **Kalshi Integration**: Real-time market data from Kalshi prediction markets
- **No Funding Rates**: Unlike traditional perps, no ongoing funding payments
- **Forced Expiry**: All positions settle at market expiration
- **Isolated Margin**: Each position has its own collateral
- **Liquidation Engine**: Automated liquidations protect the protocol
- **Insurance Fund**: Backstop for under-collateralized liquidations

## Architecture

```
perpX/
├── programs/               # Solana smart contracts (Anchor)
│   └── prediction-perps/
│       ├── src/
│       │   ├── lib.rs           # Program entry point
│       │   ├── instructions/    # Trading instructions
│       │   ├── state/           # Account structures
│       │   ├── utils/           # Helper functions
│       │   └── errors.rs        # Custom errors
│
├── app/                    # Next.js frontend
│   ├── src/
│   │   ├── app/                 # App router pages
│   │   ├── components/          # React components
│   │   ├── hooks/               # Custom hooks
│   │   ├── lib/                 # Utilities & constants
│   │   └── stores/              # Zustand state management
│   └── public/                  # Static assets
│
├── keeper/                 # Keeper bot service
│   └── src/
│       ├── index.ts             # Main entry point
│       ├── liquidator.ts        # Liquidation bot
│       ├── settler.ts           # Settlement bot
│       └── priceUpdater.ts      # Price oracle updates
│
├── scripts/                # Deployment & utility scripts
│   ├── initialize-devnet.ts     # Initialize protocol
│   ├── create-new-market.ts     # Create single market
│   ├── sync-kalshi-markets.ts   # Bulk sync markets
│   └── mint-test-usdc.ts        # Mint test tokens
│
└── tests/                  # Integration tests
```

## Tech Stack

| Component | Technology |
|-----------|------------|
| Smart Contracts | Rust, Anchor Framework |
| Frontend | Next.js 14, React 18, TypeScript |
| Styling | Tailwind CSS |
| State Management | Zustand |
| Charts | Lightweight Charts (TradingView) |
| Wallet | Solana Wallet Adapter |
| Blockchain | Solana (Devnet) |
| Collateral | USDC (Circle Devnet) |

## Getting Started

### Prerequisites

- Node.js 18+
- Rust & Cargo
- Solana CLI
- Anchor CLI 0.30.1+

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/e-man07/kalshi.git
   cd kalshi/prediction-perps
   ```

2. **Install dependencies**
   ```bash
   # Root dependencies
   yarn install

   # Frontend dependencies
   cd app && npm install

   # Keeper dependencies
   cd ../keeper && npm install
   ```

3. **Configure Solana CLI for devnet**
   ```bash
   solana config set --url devnet
   ```

4. **Set up environment variables**
   ```bash
   # Frontend
   cp app/.env.example app/.env.local

   # Keeper
   cp keeper/.env.example keeper/.env
   ```

### Running Locally

1. **Start the frontend**
   ```bash
   cd app
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000)

2. **Run the keeper bot** (optional)
   ```bash
   cd keeper
   npm run dev
   ```

## Deployment

### Smart Contract (Devnet)

The program is deployed to Solana Devnet at:
```
C5aeAdDofqXDwf39wPz21DXajvgu993UeghATenu9xyN
```

To deploy your own instance:
```bash
anchor build
anchor deploy --provider.cluster devnet
```

### Initialize Protocol

```bash
npx ts-node scripts/initialize-devnet.ts
```

This creates:
- Global configuration account
- Insurance vault
- Treasury settings

## Scripts

### Create a Single Market

```bash
npx ts-node scripts/create-new-market.ts <KALSHI_TICKER>

# Example
npx ts-node scripts/create-new-market.ts KXBTC-25MAR28-B100000
```

### Sync All Kalshi Markets

Bulk sync markets from curated Kalshi event series:
```bash
npx ts-node scripts/sync-kalshi-markets.ts
```

Supported event series:
- `KXFED` - Federal Reserve rate decisions
- `KXCPI` - CPI inflation data
- `KXJOBS` - Jobs reports
- `KXGDP` - GDP data
- `KXBTC` - Bitcoin price
- `KXETH` - Ethereum price
- `INX` - S&P 500
- `NASDAQ100` - Nasdaq

### Get Test USDC

Use Circle's faucet to get devnet USDC:
1. Visit [https://faucet.circle.com/](https://faucet.circle.com/)
2. Select **Solana Devnet**
3. Enter your wallet address
4. Request tokens

## Trading Guide

### Opening a Position

1. Connect your Solana wallet (Phantom, Solflare, etc.)
2. Browse markets or search for a specific ticker
3. Select a market to trade
4. Choose **Long** (betting YES) or **Short** (betting NO)
5. Set your leverage (1-40x)
6. Enter collateral amount (in USDC)
7. Review and confirm the transaction

### Position Management

- **Add Margin**: Increase collateral to reduce liquidation risk
- **Remove Margin**: Withdraw excess collateral (if margin ratio allows)
- **Close Position**: Exit your position at current market price

### Liquidation

Positions are liquidated when the margin ratio falls below the maintenance margin requirement. Monitor your positions to avoid liquidation.

## Smart Contract Instructions

| Instruction | Description |
|-------------|-------------|
| `initialize` | Initialize the protocol |
| `create_market` | Create a new prediction market |
| `open_position` | Open a leveraged position |
| `close_position` | Close an existing position |
| `add_margin` | Add collateral to a position |
| `remove_margin` | Remove collateral from a position |
| `liquidate` | Liquidate an undercollateralized position |
| `settle_market` | Settle a market after expiry |
| `claim_settlement` | Claim funds from a settled position |

## Keeper Bot

The keeper bot automates critical protocol functions:

```bash
# Run all keeper functions
npm run dev

# Run specific functions
npm run liquidate       # Only liquidations
npm run settle          # Only settlements
npm run update-prices   # Only price updates
```

## Environment Variables

### Frontend (`app/.env.local`)
```env
NEXT_PUBLIC_NETWORK=devnet
NEXT_PUBLIC_RPC_URL=https://api.devnet.solana.com
```

### Keeper (`keeper/.env`)
```env
RPC_URL=https://api.devnet.solana.com
PRIVATE_KEY=<your-base58-private-key>
```

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License - see [LICENSE](LICENSE) for details.

## Links

- [Kalshi](https://kalshi.com) - Prediction market data source
- [Solana](https://solana.com) - Blockchain platform
- [Anchor](https://anchor-lang.com) - Solana framework

---

<p align="center">
  Built with passion on Solana
</p>
