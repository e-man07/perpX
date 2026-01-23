import type { Metadata } from "next";
import localFont from "next/font/local";
import Image from "next/image";
import "./globals.css";
import { WalletProvider } from "@/components/WalletProvider";
import { Header } from "@/components/layout/Header";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});

const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "perpX | The Secondary Market for Kalshi on Solana",
  description:
    "Trade Kalshi prediction markets with up to 40x leverage on Solana. The decentralized secondary market for Kalshi - go long or short on any outcome, permissionless and non-custodial.",
  keywords: [
    "kalshi",
    "prediction markets",
    "kalshi secondary market",
    "perpetuals",
    "solana",
    "defi",
    "leverage trading",
    "perpx",
  ],
  openGraph: {
    title: "perpX | The Secondary Market for Kalshi",
    description:
      "Trade Kalshi markets with up to 40x leverage on Solana. Permissionless, non-custodial, no funding rates.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "perpX - Trade Kalshi with Leverage",
    description: "The decentralized secondary market for Kalshi prediction markets on Solana. Up to 40x leverage.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-black text-white min-h-screen`}
      >
        <WalletProvider>
          <div className="relative flex flex-col min-h-screen">
            <Header />
            <main className="flex-1 relative z-10">{children}</main>

            {/* Footer */}
            <footer className="relative z-10 border-t border-border py-8 mt-auto">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex flex-col md:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <Image
                      src="/perpx-logo.png"
                      alt="perpX"
                      width={100}
                      height={28}
                      className="h-6 w-auto"
                    />
                  </div>

                  <div className="flex items-center gap-6 text-sm text-text-muted">
                    <a
                      href="https://github.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-white transition-colors"
                    >
                      GitHub
                    </a>
                    <a
                      href="https://twitter.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-white transition-colors"
                    >
                      Twitter
                    </a>
                    <a
                      href="https://docs.example.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-white transition-colors"
                    >
                      Docs
                    </a>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-text-muted">
                    <span className="status-dot status-active" />
                    <span>Devnet</span>
                    <span className="mx-2">|</span>
                    <span>Built on Solana</span>
                    <span className="mx-2">|</span>
                    <a
                      href="https://kalshi.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-kalshi hover:underline"
                    >
                      Powered by Kalshi
                    </a>
                  </div>
                </div>
              </div>
            </footer>
          </div>
        </WalletProvider>
      </body>
    </html>
  );
}
