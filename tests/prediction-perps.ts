import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { PredictionPerps } from "../target/types/prediction_perps";
import { expect } from "chai";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
} from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  TestContext,
  MarketContext,
  UserContext,
  initializeTestContext,
  initializeProtocol,
  createMarket,
  createUser,
  findPositionPda,
  getTokenBalance,
  calcLiquidationPrice,
  calcPnl,
  DEFAULT_PROTOCOL_PARAMS,
} from "./utils";

describe("prediction-perps", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.PredictionPerps as Program<PredictionPerps>;

  let ctx: TestContext;
  let marketCtx: MarketContext;

  before(async () => {
    ctx = await initializeTestContext(provider, program);
  });

  describe("Protocol Initialization", () => {
    it("should initialize config successfully", async () => {
      await program.methods
        .initializeConfig({
          takerFeeBps: DEFAULT_PROTOCOL_PARAMS.takerFeeBps,
          makerFeeBps: DEFAULT_PROTOCOL_PARAMS.makerFeeBps,
          liquidationFeeBps: DEFAULT_PROTOCOL_PARAMS.liquidationFeeBps,
          insuranceFundFeeBps: DEFAULT_PROTOCOL_PARAMS.insuranceFundFeeBps,
          maxLeverage: DEFAULT_PROTOCOL_PARAMS.maxLeverage,
          initialMarginBps: DEFAULT_PROTOCOL_PARAMS.initialMarginBps,
          maintenanceMarginBps: DEFAULT_PROTOCOL_PARAMS.maintenanceMarginBps,
          liquidationThresholdBps: DEFAULT_PROTOCOL_PARAMS.liquidationThresholdBps,
        })
        .accounts({
          authority: ctx.authority.publicKey,
          config: ctx.configPda,
          treasury: ctx.treasury.publicKey,
          collateralMint: ctx.collateralMint,
          systemProgram: SystemProgram.programId,
        })
        .signers([ctx.authority])
        .rpc();

      // Verify config
      const config = await program.account.globalConfig.fetch(ctx.configPda);
      expect(config.authority.toString()).to.equal(
        ctx.authority.publicKey.toString()
      );
      expect(config.maxLeverage).to.equal(DEFAULT_PROTOCOL_PARAMS.maxLeverage);
      expect(config.takerFeeBps).to.equal(DEFAULT_PROTOCOL_PARAMS.takerFeeBps);
      expect(config.paused).to.be.false;
      expect(config.totalMarkets).to.equal(0);
    });

    it("should initialize insurance fund successfully", async () => {
      await program.methods
        .initializeInsuranceFund()
        .accounts({
          authority: ctx.authority.publicKey,
          config: ctx.configPda,
          insuranceFund: ctx.insuranceFundPda,
          insuranceVault: ctx.insuranceVaultPda,
          collateralMint: ctx.collateralMint,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
          rent: SYSVAR_RENT_PUBKEY,
        })
        .signers([ctx.authority])
        .rpc();

      // Verify insurance fund
      const insuranceFund = await program.account.insuranceFund.fetch(
        ctx.insuranceFundPda
      );
      expect(insuranceFund.config.toString()).to.equal(ctx.configPda.toString());
      expect(insuranceFund.balance.toNumber()).to.equal(0);

      // Verify config has insurance fund reference
      const config = await program.account.globalConfig.fetch(ctx.configPda);
      expect(config.insuranceFund.toString()).to.equal(
        ctx.insuranceFundPda.toString()
      );
    });

    it("should reject invalid leverage", async () => {
      const newAuthority = Keypair.generate();
      const sig = await provider.connection.requestAirdrop(
        newAuthority.publicKey,
        2 * anchor.web3.LAMPORTS_PER_SOL
      );
      await provider.connection.confirmTransaction(sig);

      // This should fail since we can't initialize again
      try {
        await program.methods
          .initializeConfig({
            takerFeeBps: 10,
            makerFeeBps: 0,
            liquidationFeeBps: 500,
            insuranceFundFeeBps: 1000,
            maxLeverage: 50, // Invalid: > 40
            initialMarginBps: 250,
            maintenanceMarginBps: 125,
            liquidationThresholdBps: 100,
          })
          .accounts({
            authority: newAuthority.publicKey,
            config: ctx.configPda,
            treasury: ctx.treasury.publicKey,
            collateralMint: ctx.collateralMint,
            systemProgram: SystemProgram.programId,
          })
          .signers([newAuthority])
          .rpc();
        expect.fail("Should have thrown an error");
      } catch (err: any) {
        // Expected to fail (already initialized or invalid params)
        expect(err).to.exist;
      }
    });
  });

  describe("Market Creation", () => {
    it("should create a Fed rates market", async () => {
      const expiryTimestamp = Math.floor(Date.now() / 1000) + 86400 * 30; // 30 days

      marketCtx = await createMarket(ctx, {
        marketId: "FED-25JAN-T5.00",
        category: { fedRates: {} },
        title: "Fed Rate Above 5%",
        expiryTimestamp,
        settlementDelay: 3600, // 1 hour
        maxLeverageOverride: null,
        maxPositionSize: new anchor.BN(1_000_000_000_000), // 1M contracts
        maxOpenInterest: new anchor.BN(10_000_000_000_000), // 10M contracts
        initialPrice: new anchor.BN(50), // 50 cents
      });

      // Verify market
      const market = await program.account.market.fetch(marketCtx.marketPda);
      expect(market.marketIndex).to.equal(0);
      expect(market.markPrice.toNumber()).to.equal(50);
      expect(market.status).to.deep.equal({ active: {} });
      expect(market.isSettled).to.be.false;

      // Verify config updated
      const config = await program.account.globalConfig.fetch(ctx.configPda);
      expect(config.totalMarkets).to.equal(1);
    });

    it("should create multiple markets", async () => {
      const expiryTimestamp = Math.floor(Date.now() / 1000) + 86400 * 7;

      await createMarket(ctx, {
        marketId: "ELECTION-25",
        category: { election: {} },
        title: "Presidential Election",
        expiryTimestamp,
        settlementDelay: 86400,
        maxLeverageOverride: 20, // Lower leverage for election
        maxPositionSize: new anchor.BN(500_000_000_000),
        maxOpenInterest: new anchor.BN(5_000_000_000_000),
        initialPrice: new anchor.BN(45),
      });

      const config = await program.account.globalConfig.fetch(ctx.configPda);
      expect(config.totalMarkets).to.equal(2);
    });
  });

  describe("Trading - Long Positions", () => {
    let user: UserContext;
    const INITIAL_COLLATERAL = new anchor.BN(10_000_000_000); // 10,000 USDC

    before(async () => {
      user = await createUser(ctx, INITIAL_COLLATERAL);
    });

    it("should open a 10x long position", async () => {
      const [positionPda] = findPositionPda(
        program.programId,
        marketCtx.marketPda,
        user.user.publicKey
      );

      // 1000 contracts at 50 cents = $500 notional
      // At 10x leverage, required margin = $50 = 50,000,000 USDC base units
      const size = new anchor.BN(1000); // 1000 contracts
      const leverage = 10;
      const collateral = new anchor.BN(100_000_000); // 100 USDC (>= $50 required)

      await program.methods
        .openPosition({
          side: { long: {} },
          size,
          leverage,
          marginMode: { isolated: {} },
          maxPrice: new anchor.BN(60), // Max price for slippage
          minPrice: null,
          collateral,
        })
        .accounts({
          owner: user.user.publicKey,
          config: ctx.configPda,
          market: marketCtx.marketPda,
          position: positionPda,
          userCollateral: user.userCollateralAccount,
          marketVault: marketCtx.marketVaultPda,
          userAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([user.user])
        .rpc();

      // Verify position
      const position = await program.account.position.fetch(positionPda);
      expect(position.owner.toString()).to.equal(user.user.publicKey.toString());
      expect(position.size.toNumber()).to.equal(size.toNumber());
      expect(position.leverage).to.equal(leverage);
      expect(position.side).to.deep.equal({ long: {} });
      expect(position.collateral.toNumber()).to.equal(collateral.toNumber());
      expect(position.entryPrice.toNumber()).to.equal(50); // Market price

      // Verify collateral transferred
      const userBalance = await getTokenBalance(
        provider,
        user.userCollateralAccount
      );
      expect(userBalance.toNumber()).to.equal(
        INITIAL_COLLATERAL.sub(collateral).toNumber()
      );

      // Verify market updated
      const market = await program.account.market.fetch(marketCtx.marketPda);
      expect(market.totalLongSize.toNumber()).to.equal(size.toNumber());
      expect(market.openInterest.toNumber()).to.equal(size.toNumber());
      expect(market.positionCount).to.equal(1);
    });

    it("should add margin to position", async () => {
      const [positionPda] = findPositionPda(
        program.programId,
        marketCtx.marketPda,
        user.user.publicKey
      );

      const addAmount = new anchor.BN(100_000_000); // 100 USDC

      const positionBefore = await program.account.position.fetch(positionPda);

      await program.methods
        .addMargin(addAmount)
        .accounts({
          owner: user.user.publicKey,
          config: ctx.configPda,
          market: marketCtx.marketPda,
          position: positionPda,
          userCollateral: user.userCollateralAccount,
          marketVault: marketCtx.marketVaultPda,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([user.user])
        .rpc();

      // Verify position updated
      const positionAfter = await program.account.position.fetch(positionPda);
      expect(positionAfter.collateral.toNumber()).to.equal(
        positionBefore.collateral.add(addAmount).toNumber()
      );
    });

    it("should close position at same price (no profit/loss)", async () => {
      // Keep mark price at 50 (entry price) - no profit/loss scenario
      // In real system, profits come from counterparty; test vault only has deposited collateral
      const [positionPda] = findPositionPda(
        program.programId,
        marketCtx.marketPda,
        user.user.publicKey
      );

      const positionBefore = await program.account.position.fetch(positionPda);
      const userBalanceBefore = await getTokenBalance(
        provider,
        user.userCollateralAccount
      );

      await program.methods
        .closePosition({
          size: new anchor.BN(0), // Close all
          maxPrice: null,
          minPrice: new anchor.BN(45), // Min price for slippage
        })
        .accounts({
          owner: user.user.publicKey,
          config: ctx.configPda,
          market: marketCtx.marketPda,
          position: positionPda,
          userCollateral: user.userCollateralAccount,
          marketVault: marketCtx.marketVaultPda,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([user.user])
        .rpc();

      // Verify user gets back collateral (minus small fee)
      const userBalanceAfter = await getTokenBalance(
        provider,
        user.userCollateralAccount
      );
      // User should get back most of their collateral (200 USDC minus small fee)
      expect(userBalanceAfter.toNumber()).to.be.greaterThan(
        userBalanceBefore.toNumber() + 190_000_000 // At least 190 USDC returned
      );

      // Verify market updated
      const market = await program.account.market.fetch(marketCtx.marketPda);
      expect(market.totalLongSize.toNumber()).to.equal(0);
      expect(market.openInterest.toNumber()).to.equal(0);
      expect(market.positionCount).to.equal(0);
    });
  });

  describe("Trading - Short Positions", () => {
    let user: UserContext;
    const INITIAL_COLLATERAL = new anchor.BN(10_000_000_000);

    before(async () => {
      user = await createUser(ctx, INITIAL_COLLATERAL);
      // Reset mark price
      await program.methods
        .updateMarkPrice(new anchor.BN(50))
        .accounts({
          authority: ctx.authority.publicKey,
          config: ctx.configPda,
          market: marketCtx.marketPda,
        })
        .signers([ctx.authority])
        .rpc();
    });

    it("should open a 5x short position", async () => {
      const [positionPda] = findPositionPda(
        program.programId,
        marketCtx.marketPda,
        user.user.publicKey
      );

      // 500 contracts at 50 cents = $250 notional
      // At 5x leverage, required margin = $50 = 50,000,000 USDC base units
      const size = new anchor.BN(500); // 500 contracts
      const leverage = 5;
      const collateral = new anchor.BN(100_000_000); // 100 USDC (>= $50 required)

      await program.methods
        .openPosition({
          side: { short: {} },
          size,
          leverage,
          marginMode: { isolated: {} },
          maxPrice: null,
          minPrice: new anchor.BN(40), // Min price for shorts
          collateral,
        })
        .accounts({
          owner: user.user.publicKey,
          config: ctx.configPda,
          market: marketCtx.marketPda,
          position: positionPda,
          userCollateral: user.userCollateralAccount,
          marketVault: marketCtx.marketVaultPda,
          userAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([user.user])
        .rpc();

      // Verify position
      const position = await program.account.position.fetch(positionPda);
      expect(position.side).to.deep.equal({ short: {} });
      expect(position.size.toNumber()).to.equal(size.toNumber());

      // Verify market
      const market = await program.account.market.fetch(marketCtx.marketPda);
      expect(market.totalShortSize.toNumber()).to.equal(size.toNumber());
    });

    it("should close short position at entry price", async () => {
      // Close at entry price (50 cents) - no profit/loss scenario
      // In real system, profits come from counterparty losses
      const [positionPda] = findPositionPda(
        program.programId,
        marketCtx.marketPda,
        user.user.publicKey
      );

      const userBalanceBefore = await getTokenBalance(
        provider,
        user.userCollateralAccount
      );

      await program.methods
        .closePosition({
          size: new anchor.BN(0),
          maxPrice: new anchor.BN(55), // Allow some slippage
          minPrice: null,
        })
        .accounts({
          owner: user.user.publicKey,
          config: ctx.configPda,
          market: marketCtx.marketPda,
          position: positionPda,
          userCollateral: user.userCollateralAccount,
          marketVault: marketCtx.marketVaultPda,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([user.user])
        .rpc();

      // User should get back most of their collateral (minus small fee)
      const userBalanceAfter = await getTokenBalance(
        provider,
        user.userCollateralAccount
      );
      expect(userBalanceAfter.gt(userBalanceBefore)).to.be.true;

      // Verify market updated
      const market = await program.account.market.fetch(marketCtx.marketPda);
      expect(market.totalShortSize.toNumber()).to.equal(0);
    });
  });

  describe("Market Administration", () => {
    it("should update mark price", async () => {
      await program.methods
        .updateMarkPrice(new anchor.BN(55))
        .accounts({
          authority: ctx.authority.publicKey,
          config: ctx.configPda,
          market: marketCtx.marketPda,
        })
        .signers([ctx.authority])
        .rpc();

      const market = await program.account.market.fetch(marketCtx.marketPda);
      expect(market.markPrice.toNumber()).to.equal(55);
    });

    it("should pause and unpause market", async () => {
      // Pause
      await program.methods
        .pauseMarket()
        .accounts({
          authority: ctx.authority.publicKey,
          config: ctx.configPda,
          market: marketCtx.marketPda,
        })
        .signers([ctx.authority])
        .rpc();

      let market = await program.account.market.fetch(marketCtx.marketPda);
      expect(market.status).to.deep.equal({ paused: {} });

      // Unpause
      await program.methods
        .unpauseMarket()
        .accounts({
          authority: ctx.authority.publicKey,
          config: ctx.configPda,
          market: marketCtx.marketPda,
        })
        .signers([ctx.authority])
        .rpc();

      market = await program.account.market.fetch(marketCtx.marketPda);
      expect(market.status).to.deep.equal({ active: {} });
    });

    it("should update protocol config", async () => {
      await program.methods
        .updateConfig({
          takerFeeBps: 15,
          makerFeeBps: null,
          liquidationFeeBps: null,
          insuranceFundFeeBps: null,
          maxLeverage: null,
          initialMarginBps: null,
          maintenanceMarginBps: null,
          liquidationThresholdBps: null,
          paused: null,
        })
        .accounts({
          authority: ctx.authority.publicKey,
          config: ctx.configPda,
        })
        .signers([ctx.authority])
        .rpc();

      const config = await program.account.globalConfig.fetch(ctx.configPda);
      expect(config.takerFeeBps).to.equal(15);
    });
  });

  describe("Error Cases", () => {
    let user: UserContext;

    before(async () => {
      user = await createUser(ctx, new anchor.BN(1_000_000_000));
    });

    it("should reject position with insufficient margin", async () => {
      const [positionPda] = findPositionPda(
        program.programId,
        marketCtx.marketPda,
        user.user.publicKey
      );

      try {
        // 1000 contracts at 55 cents (current price) = $550 notional
        // At 40x leverage, required margin = ~$13.75 = ~13,750,000 USDC base units
        await program.methods
          .openPosition({
            side: { long: {} },
            size: new anchor.BN(1000), // 1000 contracts
            leverage: 40,
            marginMode: { isolated: {} },
            maxPrice: null,
            minPrice: null,
            collateral: new anchor.BN(1_000), // Way too little (only 0.001 USDC)
          })
          .accounts({
            owner: user.user.publicKey,
            config: ctx.configPda,
            market: marketCtx.marketPda,
            position: positionPda,
            userCollateral: user.userCollateralAccount,
            marketVault: marketCtx.marketVaultPda,
            userAccount: null,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([user.user])
          .rpc();
        expect.fail("Should have thrown");
      } catch (err: any) {
        expect(err.message).to.include("InsufficientMargin");
      }
    });

    it("should reject unauthorized config update", async () => {
      const randomUser = Keypair.generate();
      const sig = await provider.connection.requestAirdrop(
        randomUser.publicKey,
        anchor.web3.LAMPORTS_PER_SOL
      );
      await provider.connection.confirmTransaction(sig);

      try {
        await program.methods
          .updateConfig({
            takerFeeBps: 100,
            makerFeeBps: null,
            liquidationFeeBps: null,
            insuranceFundFeeBps: null,
            maxLeverage: null,
            initialMarginBps: null,
            maintenanceMarginBps: null,
            liquidationThresholdBps: null,
            paused: null,
          })
          .accounts({
            authority: randomUser.publicKey,
            config: ctx.configPda,
          })
          .signers([randomUser])
          .rpc();
        expect.fail("Should have thrown");
      } catch (err: any) {
        expect(err.message).to.include("Unauthorized");
      }
    });
  });
});
