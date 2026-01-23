"use client";

import { FC, useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { CustomWalletButton } from "@/components/CustomWalletButton";

export const Header: FC = () => {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { connected } = useWallet();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 10);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Close mobile menu on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const navItems = [
    { href: "/", label: "Markets", show: true },
    { href: "/portfolio", label: "Portfolio", show: mounted && connected },
  ];

  return (
    <header
      className={`sticky top-0 z-50 transition-all duration-300 ${
        scrolled || mobileMenuOpen
          ? "bg-black/90 backdrop-blur-md border-b border-border"
          : "bg-transparent border-b border-transparent"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-14 sm:h-16">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 sm:gap-3 group">
            {/* Custom Logo Mark */}
            <div className="relative w-8 h-8 sm:w-9 sm:h-9">
              {/* Outer glow */}
              <div className="absolute inset-0 bg-kalshi/20 rounded-lg blur-md group-hover:bg-kalshi/30 transition-all" />
              {/* Logo shape */}
              <div className="relative w-full h-full bg-gradient-to-br from-kalshi to-kalshi-600 rounded-lg flex items-center justify-center overflow-hidden">
                {/* Inner pattern */}
                <svg
                  className="w-4 h-4 sm:w-5 sm:h-5 text-black"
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
              <span className="text-base sm:text-lg font-bold text-white leading-tight tracking-tight">
                Prediction
              </span>
              <span className="text-[9px] sm:text-[10px] font-mono text-kalshi uppercase tracking-[0.2em] leading-none">
                PERPS
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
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

          {/* Right Side */}
          <div className="flex items-center gap-2 sm:gap-4">
            {/* Network Badge - hidden on mobile */}
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-50 border border-border">
              <span className="status-dot status-active" />
              <span className="text-xs font-medium text-text-secondary">
                Devnet
              </span>
            </div>

            {/* Wallet Button */}
            {mounted && <CustomWalletButton />}

            {/* Mobile Menu Button */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 text-text-secondary hover:text-white transition-colors"
              aria-label="Toggle menu"
            >
              {mobileMenuOpen ? (
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              ) : (
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-border bg-black/95 backdrop-blur-md">
          <nav className="max-w-7xl mx-auto px-4 py-4 space-y-1">
            {navItems
              .filter((item) => item.show)
              .map((item) => {
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`block px-4 py-3 rounded-lg text-base font-medium transition-all ${
                      isActive
                        ? "text-kalshi bg-kalshi/10"
                        : "text-text-secondary hover:text-white hover:bg-surface-50"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            {/* Mobile Network Badge */}
            <div className="flex items-center gap-2 px-4 py-3 text-text-muted">
              <span className="status-dot status-active" />
              <span className="text-sm">Solana Devnet</span>
            </div>
          </nav>
        </div>
      )}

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
