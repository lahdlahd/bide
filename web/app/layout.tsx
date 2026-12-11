import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { Unaudited } from "@/components/Bits";
import ClusterTag from "@/components/ClusterTag";
import WalletButton from "@/components/WalletButton";
import WalletProviders from "@/components/WalletProviders";

export const metadata: Metadata = {
  title: "Bide: wait before you buy",
  description: "Set money aside, let Bide watch the token while you wait, then decide.",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProviders>
          <header className="top">
            <Link href="/" className="brand">
              Bide
            </Link>
            <Unaudited />
            <ClusterTag />
            <span className="spacer" />
            <Link href="/history" className="nav-link">
              History
            </Link>
            <WalletButton />
          </header>
          <main>{children}</main>
        </WalletProviders>
      </body>
    </html>
  );
}
