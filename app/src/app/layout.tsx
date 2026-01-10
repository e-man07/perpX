import type { Metadata } from "next";
import localFont from "next/font/local";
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
  title: "Prediction Perps | Leveraged Prediction Markets on Solana",
  description:
    "Trade prediction markets with up to 40x leverage on Solana. Long or short any outcome with forced expiry, no funding rates, and real Kalshi market integration.",
  keywords: [
    "prediction markets",
    "perpetuals",
    "solana",
    "defi",
    "leverage trading",
    "kalshi",
  ],
  openGraph: {
    title: "Prediction Perps | Leveraged Prediction Markets",
    description:
      "Trade predictions with up to 40x leverage. No funding rates. Built on Solana.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Prediction Perps",
    description: "Trade predictions with up to 40x leverage on Solana",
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
                    <div className="w-7 h-7 bg-gradient-to-br from-kalshi to-kalshi-600 rounded-lg flex items-center justify-center">
                      <svg
                        className="w-4 h-4 text-black"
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
                    <span className="text-sm text-text-secondary">
                      Prediction Perps
                    </span>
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
