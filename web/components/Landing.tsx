"use client";
// The interactive bits of the landing page: the menu on mobile, the looping
// example card, and the demo wallet card with its live numbers.
import { Check, Copy, ExternalLink, Menu, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { shortAddress, usd } from "@/lib/format";
import { explorerAddress } from "@/lib/solana/config";
import { Brand } from "./AppShell";
import { Skeleton } from "./ui";
import { useWalletView } from "./WalletData";

export function LandingNav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="lnav">
      <div className="lnav-in">
        <Brand href="/" />
        <nav className={`lnav-links${open ? " open" : ""}`} aria-label="Sections" onClick={() => setOpen(false)}>
          <a href="#how">How it works</a>
          <a href="#demo">Demo</a>
          <a href="#faq">FAQ</a>
        </nav>
        <button className="btn btn-ghost lnav-menu" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? <X size={20} strokeWidth={1.75} /> : <Menu size={20} strokeWidth={1.75} />}
        </button>
        <Link href="/app" className="btn btn-primary">
          Open the app
        </Link>
      </div>
    </header>
  );
}

export function CopyButton({ text, label = "Copy address" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn-ghost"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          // clipboard blocked: nothing to do
        }
      }}
    >
      {done ? <Check size={16} strokeWidth={1.75} className="up" /> : <Copy size={16} strokeWidth={1.75} />}
      {done ? "Copied" : "Copy"}
    </button>
  );
}

/** The hero's "Example" card: a bide waiting, then the decision. CSS only. */
export function DemoCard() {
  return (
    <div className="demo-card" aria-label="Example of a bide: a 1 hour wait, then the decision">
      <span className="tag tag-decide demo-label">Example</span>
      <div className="card demo-face wait">
        <div className="row">
          <span className="logo-fallback" style={{ width: 36, height: 36 }}>
            M
          </span>
          <div className="grow">
            <strong className="paper">Moonfrog</strong> <span className="tag tag-sym">$MFROG</span>
            <p className="small mist">
              <span className="num paper">2</span> USDC · 1 hour
            </p>
          </div>
        </div>
        <div style={{ display: "grid", placeItems: "center", padding: "12px 0" }}>
          <svg width="120" height="120" viewBox="0 0 120 120" style={{ transform: "rotate(-90deg)" }} aria-hidden>
            <circle cx="60" cy="60" r="48" fill="none" stroke="var(--slate)" strokeWidth="8" />
            <circle className="demo-ring" cx="60" cy="60" r="48" fill="none" stroke="var(--sand)" strokeWidth="8" strokeLinecap="round" />
          </svg>
        </div>
        <p className="small mist" style={{ textAlign: "center" }}>
          Bide is watching the price, liquidity and the biggest holders.
        </p>
      </div>
      <div className="card demo-face decide decision-card">
        <h3>Time to decide: Moonfrog</h3>
        <p className="summary">Price down 42%, liquidity halved.</p>
        <div className="decide-buttons">
          <span className="btn btn-primary">Buy $MFROG</span>
          <span className="btn btn-secondary">Walk away</span>
          <span className="btn btn-ghost">Bide again</span>
        </div>
      </div>
    </div>
  );
}

/** "See exactly what we tested": the demo wallet's numbers, read live. */
export function DemoWallet({ address }: { address: string | null }) {
  const state = useWalletView(address);
  if (!address) {
    return (
      <div className="card stack" style={{ gap: 8 }}>
        <h3>See exactly what we tested</h3>
        <p className="muted small">The demo wallet goes here once it&apos;s set.</p>
      </div>
    );
  }
  const rows = state.data?.history.rows ?? [];
  const t = state.data?.history.totals;
  const stat = (label: string, value: React.ReactNode) => (
    <div className="tile" style={{ padding: 14 }}>
      <span className="muted small">{label}</span>
      <span className="num paper" style={{ fontSize: "1.25rem", fontWeight: 600 }}>
        {value}
      </span>
    </div>
  );
  return (
    <div className="card stack" style={{ gap: 14 }}>
      <h3>See exactly what we tested</h3>
      <div className="row">
        <span className="mono paper">{shortAddress(address)}</span>
        <CopyButton text={address} />
      </div>
      {t ? (
        <div className="tiles" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
          {stat("Bides made", t.bides)}
          {stat("Walked away", rows.filter((r) => r.kind === "walk").length)}
          {stat("Bought", rows.filter((r) => r.kind === "buy").length)}
          {stat(
            "Saved · missed",
            <>
              <span className="up">{usd(t.saved)}</span> · <span className={t.missed > 0 ? "down" : "flat"}>{usd(t.missed)}</span>
            </>,
          )}
        </div>
      ) : state.error ? (
        <p className="muted small">Couldn&apos;t load the demo wallet&apos;s numbers just now.</p>
      ) : (
        <Skeleton h={72} />
      )}
      <div className="row">
        <Link href={`/app/wallet/${address}`} className="btn btn-primary">
          View the demo wallet in Bide
        </Link>
        <a href={explorerAddress(address)} target="_blank" rel="noreferrer" className="btn btn-secondary">
          View on Solana explorer <ExternalLink size={14} strokeWidth={1.75} />
        </a>
      </div>
    </div>
  );
}
