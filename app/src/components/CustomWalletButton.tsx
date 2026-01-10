"use client";

import { FC, useCallback, useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletName } from "@solana/wallet-adapter-base";

export const CustomWalletButton: FC = () => {
  const { wallets, select, connect, disconnect, connected, connecting, publicKey, wallet } = useWallet();
  const [showDropdown, setShowDropdown] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filter to installed wallets
  const installedWallets = useMemo(
    () => wallets.filter((w) => w.readyState === "Installed"),
    [wallets]
  );

  const handleConnect = useCallback(
    async (walletName: WalletName) => {
      try {
        setError(null);
        console.log("[Wallet] Selecting wallet:", walletName);
        select(walletName);

        // Small delay to allow selection to process
        await new Promise(resolve => setTimeout(resolve, 100));

        console.log("[Wallet] Connecting...");
        await connect();
        console.log("[Wallet] Connected!");
        setShowDropdown(false);
      } catch (err: any) {
        console.error("[Wallet] Connection error:", err);
        setError(err.message || "Failed to connect");
      }
    },
    [select, connect]
  );

  const handleDisconnect = useCallback(async () => {
    try {
      await disconnect();
      setShowDropdown(false);
    } catch (err: any) {
      console.error("[Wallet] Disconnect error:", err);
    }
  }, [disconnect]);

  // Connected state
  if (connected && publicKey) {
    return (
      <div className="relative">
        <button
          onClick={() => setShowDropdown(!showDropdown)}
          className="flex items-center gap-2 bg-kalshi hover:bg-kalshi-400 text-black font-semibold rounded-lg h-11 px-4 transition-all"
        >
          {wallet?.adapter.icon && (
            <img src={wallet.adapter.icon} alt="" className="w-5 h-5" />
          )}
          <span className="font-mono text-sm">
            {publicKey.toBase58().slice(0, 4)}...{publicKey.toBase58().slice(-4)}
          </span>
        </button>

        {showDropdown && (
          <div className="absolute right-0 top-full mt-2 bg-surface-100 border border-border rounded-lg shadow-xl z-50 min-w-[200px]">
            <button
              onClick={handleDisconnect}
              className="w-full px-4 py-3 text-left text-sm text-white hover:bg-surface-50 rounded-lg transition-colors"
            >
              Disconnect
            </button>
          </div>
        )}
      </div>
    );
  }

  // Connecting state
  if (connecting) {
    return (
      <button
        disabled
        className="flex items-center gap-2 bg-surface-50 text-text-muted font-semibold rounded-lg h-11 px-5"
      >
        <div className="w-4 h-4 border-2 border-kalshi border-t-transparent rounded-full animate-spin" />
        Connecting...
      </button>
    );
  }

  // Disconnected state
  return (
    <div className="relative">
      <button
        onClick={() => setShowDropdown(!showDropdown)}
        className="bg-kalshi hover:bg-kalshi-400 text-black font-semibold rounded-lg h-11 px-5 transition-all hover:shadow-[0_0_20px_rgba(0,214,50,0.4)]"
      >
        Select Wallet
      </button>

      {showDropdown && (
        <div className="absolute right-0 top-full mt-2 bg-surface-100 border border-border rounded-xl shadow-xl z-50 min-w-[280px] overflow-hidden">
          <div className="p-4 border-b border-border">
            <h3 className="text-white font-semibold">Connect Wallet</h3>
            <p className="text-text-muted text-sm mt-1">Select a wallet to connect</p>
          </div>

          {error && (
            <div className="mx-4 mt-3 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
              <p className="text-red-400 text-sm">{error}</p>
            </div>
          )}

          <div className="p-2">
            {installedWallets.length === 0 ? (
              <div className="p-4 text-center">
                <p className="text-text-muted text-sm">No wallets detected</p>
                <a
                  href="https://phantom.app/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-kalshi text-sm hover:underline mt-2 inline-block"
                >
                  Install Phantom →
                </a>
              </div>
            ) : (
              installedWallets.map((w) => (
                <button
                  key={w.adapter.name}
                  onClick={() => handleConnect(w.adapter.name)}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-surface-50 rounded-lg transition-colors"
                >
                  {w.adapter.icon && (
                    <img src={w.adapter.icon} alt="" className="w-6 h-6" />
                  )}
                  <span className="text-white font-medium">{w.adapter.name}</span>
                  <span className="ml-auto text-xs text-kalshi">Detected</span>
                </button>
              ))
            )}
          </div>

          {/* Close button */}
          <div className="p-2 border-t border-border">
            <button
              onClick={() => setShowDropdown(false)}
              className="w-full px-4 py-2 text-text-muted text-sm hover:text-white transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Backdrop to close dropdown */}
      {showDropdown && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setShowDropdown(false)}
        />
      )}
    </div>
  );
};

export default CustomWalletButton;
