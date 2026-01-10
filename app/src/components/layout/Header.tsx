"use client";

import { FC, useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";

// Dynamically import wallet button to avoid SSR issues
const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false, loading: () => <div className="h-10 w-32 bg-surface-50 rounded-lg animate-pulse" /> }
);

// Client-side navigation component
function WalletNavInner({ pathname }: { pathname: string }) {
  const { useWallet } = require("@solana/wallet-adapter-react");
  const { connected } = useWallet();

  const navItems = [
    { href: "/", label: "Markets", show: true },
    { href: "/portfolio", label: "Portfolio", show: connected },
    { href: "/leaderboard", label: "Leaderboard", show: true },
  ];

  return (
    <nav className="hidden md:flex items-center gap-1">
      {navItems
        .filter((item) => item.show)
        .map((item) => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative px-4 py-2 text-sm font-medium transition-all duration-200 rounded-lg ${
                isActive
                  ? "text-kalshi"
                  : "text-text-secondary hover:text-white"
              }`}
            >
              {item.label}
              {isActive && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-1 h-1 bg-kalshi rounded-full" />
              )}
            </Link>
          );
        })}
    </nav>
  );
}

// Dynamic wrapper
const WalletNav = dynamic(() => Promise.resolve(WalletNavInner), { ssr: false });

export const Header: FC = () => {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 10);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-50 transition-all duration-300 ${
        scrolled
          ? "bg-black/90 backdrop-blur-md border-b border-border"
          : "bg-transparent border-b border-transparent"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-3 group">
            {/* Custom Logo Mark */}
            <div className="relative w-9 h-9">
              {/* Outer glow */}
              <div className="absolute inset-0 bg-kalshi/20 rounded-lg blur-md group-hover:bg-kalshi/30 transition-all" />
              {/* Logo shape */}
              <div className="relative w-full h-full bg-gradient-to-br from-kalshi to-kalshi-600 rounded-lg flex items-center justify-center overflow-hidden">
                {/* Inner pattern */}
                <svg
                  className="w-5 h-5 text-black"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                >
                  <path d="M7 17L17 7" />
                  <path d="M7 7h10v10" />
                </svg>
              </div>
            </div>
            <div className="flex flex-col">
              <span className="text-lg font-bold text-white leading-tight tracking-tight">
                Prediction
              </span>
              <span className="text-[10px] font-mono text-kalshi uppercase tracking-[0.2em] leading-none">
                PERPS
              </span>
            </div>
          </Link>

          {/* Navigation - Client side with wallet awareness */}
          <WalletNav pathname={pathname} />

          {/* Right Side */}
          <div className="flex items-center gap-4">
            {/* Network Badge */}
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-50 border border-border">
              <span className="status-dot status-active" />
              <span className="text-xs font-medium text-text-secondary">
                Devnet
              </span>
            </div>

            {/* Wallet Button */}
            <WalletMultiButton />
          </div>
        </div>
      </div>

      {/* Subtle gradient line */}
      <div
        className={`absolute bottom-0 left-0 right-0 h-px transition-opacity duration-300 ${
          scrolled ? "opacity-100" : "opacity-0"
        }`}
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, rgba(0, 214, 50, 0.3) 50%, transparent 100%)",
        }}
      />
    </header>
  );
};

export default Header;
