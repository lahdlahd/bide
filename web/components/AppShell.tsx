"use client";
// The app's frame: a sidebar on desktop (icons only on tablet), a bottom tab
// bar on mobile, and a top bar with the page title, bell, network and wallet.
import { Clock, Hourglass, House, Lock, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import AlertsBanner from "./AlertsBanner";
import Bell from "./Bell";
import ClusterTag from "./ClusterTag";
import WalletButton from "./WalletButton";
import { useNow, useWalletData, WalletDataProvider } from "./WalletData";

const NAV = [
  { href: "/app", label: "Home", short: "Home", Icon: House, match: (p: string) => p === "/app" || p.startsWith("/app/token") },
  { href: "/app/bides", label: "My bides", short: "Bides", Icon: Hourglass, match: (p: string) => p.startsWith("/app/bides") || p.startsWith("/app/bide/") },
  { href: "/app/vault", label: "Vault", short: "Vault", Icon: Lock, match: (p: string) => p.startsWith("/app/vault") },
  { href: "/app/history", label: "History", short: "History", Icon: Clock, match: (p: string) => p.startsWith("/app/history") },
];

function title(p: string): string {
  if (p.startsWith("/app/token")) return "Token";
  if (p.startsWith("/app/bide/")) return "Bide";
  if (p.startsWith("/app/wallet")) return "Wallet (read only)";
  return NAV.find((n) => n.match(p))?.label ?? "Bide";
}

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="brand" aria-label="Bide home">
      <Hourglass size={24} strokeWidth={1.75} />
      <span>Bide</span>
    </Link>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const path = usePathname() || "/app";
  const { data } = useWalletData();
  const now = useNow(15_000);
  const openCount = data?.open.length ?? 0;
  const anyOver = !!data?.open.some((b) => now >= b.unlockAt);

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <Brand />
        {NAV.map(({ href, label, Icon, match }) => (
          <Link key={href} href={href} className="nav-item" aria-current={match(path) ? "page" : undefined} title={label}>
            <Icon size={20} strokeWidth={1.75} />
            <span className="label">{label}</span>
            {href === "/app/bides" && openCount > 0 && (
              <span className="nav-count">
                {anyOver && <span className="dot" aria-label="A wait is over" />}
                {openCount}
              </span>
            )}
            {href === "/app/bides" && anyOver && <span className="badge-dot" aria-hidden />}
          </Link>
        ))}
        <Link href="/app?new=1" className="btn btn-primary" title="New bide">
          <Plus size={18} strokeWidth={2} />
          <span className="label">New bide</span>
        </Link>
        <div className="sidebar-foot">
          <Link href="/#how">How it works</Link>
          <span className="muted">
            Data by{" "}
            <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              CoinGecko API
            </a>
          </span>
        </div>
      </nav>

      <div className="main">
        <header className="topbar">
          <Brand href="/app" />
          <span className="title">{title(path)}</span>
          <Bell />
          <ClusterTag />
          <WalletButton />
        </header>
        <main className="content" key={path}>
          <AlertsBanner />
          <div className="page">{children}</div>
        </main>
      </div>

      <nav className="tabbar" aria-label="Main">
        {NAV.map(({ href, short, Icon, match }) => (
          <Link key={href} href={href} className="tab" aria-current={match(path) ? "page" : undefined}>
            <Icon size={20} strokeWidth={1.75} />
            {short}
            {href === "/app/bides" && anyOver && <span className="badge-dot" aria-hidden />}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <WalletDataProvider>
      <Frame>{children}</Frame>
    </WalletDataProvider>
  );
}
