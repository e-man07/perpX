"use client";

import { useCallback, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddress } from "@solana/spl-token";
import { BN } from "@coral-xyz/anchor";
import { useProgram } from "./useProgram";
import {
  getGlobalConfigPDA,
  getMarketPDA,
  getMarketVaultPDA,
  getPositionPDA,
  getInsuranceVaultPDA,
  USDC_MINT,
  TREASURY_PUBKEY,
} from "@/lib/anchor/constants";

export type PositionSide = "long" | "short";
export type MarginMode = "isolated" | "cross";

export interface OpenPositionParams {
  marketIndex: number;
  side: PositionSide;
  size: number;
  leverage: number;
  collateral: number; // In USDC (will be converted to base units)
  price: number; // Current market price (entry price)
  maxPrice?: number;
  minPrice?: number;
}

export interface ClosePositionParams {
  marketIndex: number;
  size?: number; // 0 = close all
}

export function useTrading() {
  const { program, publicKey, connected } = useProgram();
  const wallet = useWallet();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openPosition = useCallback(
    async (params: OpenPositionParams) => {
      if (!program || !publicKey) {
        throw new Error("Wallet not connected");
      }

      setLoading(true);
      setError(null);

      try {
        // Get PDAs
        const [configPDA] = getGlobalConfigPDA();
        const [marketPDA] = getMarketPDA(params.marketIndex);
        const [marketVaultPDA] = getMarketVaultPDA(params.marketIndex);
        const [positionPDA] = getPositionPDA(marketPDA, publicKey);

        // Get user's USDC token account
        const userCollateral = await getAssociatedTokenAddress(
          USDC_MINT,
          publicKey
        );

        // Convert collateral to base units (USDC has 6 decimals)
        const collateralBaseUnits = new BN(params.collateral * 1_000_000);

        // Build the instruction params
        const positionSide = params.side === "long"
          ? { long: {} }
          : { short: {} };

        const marginMode = { isolated: {} }; // Default to isolated

        const openParams = {
          side: positionSide,
          size: new BN(params.size),
          leverage: params.leverage,
          marginMode,
          price: new BN(params.price), // Current market price as entry price
          maxPrice: params.maxPrice ? new BN(params.maxPrice) : null,
          minPrice: params.minPrice ? new BN(params.minPrice) : null,
          collateral: collateralBaseUnits,
        };

        // Call the instruction
        const tx = await (program.methods as any)
          .openPosition(openParams)
          .accounts({
            owner: publicKey,
            config: configPDA,
            market: marketPDA,
            position: positionPDA,
            userCollateral,
            marketVault: marketVaultPDA,
            userAccount: null,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .rpc();

        console.log("Position opened:", tx);
        return tx;
      } catch (err: any) {
        console.error("Failed to open position:", err);
        setError(err.message || "Failed to open position");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [program, publicKey]
  );

  const closePosition = useCallback(
    async (params: ClosePositionParams) => {
      if (!program || !publicKey) {
        throw new Error("Wallet not connected");
      }

      setLoading(true);
      setError(null);

      try {
        const [configPDA] = getGlobalConfigPDA();
        const [marketPDA] = getMarketPDA(params.marketIndex);
        const [marketVaultPDA] = getMarketVaultPDA(params.marketIndex);
        const [positionPDA] = getPositionPDA(marketPDA, publicKey);
        const [insuranceVaultPDA] = getInsuranceVaultPDA();

        // Debug logging
        console.log("Closing position with:", {
          marketIndex: params.marketIndex,
          marketPDA: marketPDA.toBase58(),
          positionPDA: positionPDA.toBase58(),
          owner: publicKey.toBase58(),
        });

        const userCollateral = await getAssociatedTokenAddress(
          USDC_MINT,
          publicKey
        );

        // Get treasury's token account for fee collection
        const treasuryTokenAccount = await getAssociatedTokenAddress(
          USDC_MINT,
          TREASURY_PUBKEY
        );

        const closeParams = {
          size: new BN(params.size || 0),
          maxPrice: null,
          minPrice: null,
        };

        const tx = await (program.methods as any)
          .closePosition(closeParams)
          .accounts({
            owner: publicKey,
            config: configPDA,
            market: marketPDA,
            position: positionPDA,
            userCollateral,
            marketVault: marketVaultPDA,
            treasury: treasuryTokenAccount,
            insuranceVault: insuranceVaultPDA,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .rpc();

        console.log("Position closed:", tx);
        return tx;
      } catch (err: any) {
        console.error("Failed to close position:", err);
        setError(err.message || "Failed to close position");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [program, publicKey]
  );

  const addMargin = useCallback(
    async (marketIndex: number, amount: number) => {
      if (!program || !publicKey) {
        throw new Error("Wallet not connected");
      }

      setLoading(true);
      setError(null);

      try {
        const [configPDA] = getGlobalConfigPDA();
        const [marketPDA] = getMarketPDA(marketIndex);
        const [marketVaultPDA] = getMarketVaultPDA(marketIndex);
        const [positionPDA] = getPositionPDA(marketPDA, publicKey);

        const userCollateral = await getAssociatedTokenAddress(
          USDC_MINT,
          publicKey
        );

        const amountBaseUnits = new BN(amount * 1_000_000);

        // Debug logging
        console.log("Adding margin with:", {
          marketIndex,
          amount,
          amountBaseUnits: amountBaseUnits.toString(),
          marketPDA: marketPDA.toBase58(),
          positionPDA: positionPDA.toBase58(),
          marketVaultPDA: marketVaultPDA.toBase58(),
          userCollateral: userCollateral.toBase58(),
          owner: publicKey.toBase58(),
        });

        const tx = await (program.methods as any)
          .addMargin(amountBaseUnits)
          .accounts({
            owner: publicKey,
            config: configPDA,
            market: marketPDA,
            position: positionPDA,
            userCollateral,
            marketVault: marketVaultPDA,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .rpc();

        console.log("Margin added:", tx);
        return tx;
      } catch (err: any) {
        console.error("Failed to add margin:", err);
        setError(err.message || "Failed to add margin");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [program, publicKey]
  );

  const removeMargin = useCallback(
    async (marketIndex: number, amount: number) => {
      if (!program || !publicKey) {
        throw new Error("Wallet not connected");
      }

      setLoading(true);
      setError(null);

      try {
        const [configPDA] = getGlobalConfigPDA();
        const [marketPDA] = getMarketPDA(marketIndex);
        const [marketVaultPDA] = getMarketVaultPDA(marketIndex);
        const [positionPDA] = getPositionPDA(marketPDA, publicKey);

        const userCollateral = await getAssociatedTokenAddress(
          USDC_MINT,
          publicKey
        );

        const amountBaseUnits = new BN(amount * 1_000_000);

        // Debug logging
        console.log("Removing margin with:", {
          marketIndex,
          amount,
          amountBaseUnits: amountBaseUnits.toString(),
          marketPDA: marketPDA.toBase58(),
          positionPDA: positionPDA.toBase58(),
          marketVaultPDA: marketVaultPDA.toBase58(),
          userCollateral: userCollateral.toBase58(),
          owner: publicKey.toBase58(),
        });

        const tx = await (program.methods as any)
          .removeMargin(amountBaseUnits)
          .accounts({
            owner: publicKey,
            config: configPDA,
            market: marketPDA,
            position: positionPDA,
            userCollateral,
            marketVault: marketVaultPDA,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .rpc();

        console.log("Margin removed:", tx);
        return tx;
      } catch (err: any) {
        console.error("Failed to remove margin:", err);
        setError(err.message || "Failed to remove margin");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [program, publicKey]
  );

  return {
    openPosition,
    closePosition,
    addMargin,
    removeMargin,
    loading,
    error,
    connected,
  };
}

export default useTrading;
