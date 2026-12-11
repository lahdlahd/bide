"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Attribution, ErrorNote, MockBanner } from "@/components/Bits";
import { percent, usd } from "@/lib/format";
import type { TrendingToken } from "@/lib/types";
import dynamic from "next/dynamic";

const YourBides = dynamic(() => import("@/components/YourBides"), { ssr: false });

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export default function Home() {
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [tokens, setTokens] = useState<TrendingToken[] | null>(null);
  const [mock, setMock] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/trending")
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't load trending tokens.");
        setTokens(j.tokens);
        setMock(j.mock);
      })
      .catch((e) => setLoadError(e.message));
  }, []);

  function go(e: React.FormEvent) {
    e.preventDefault();
    const a = address.trim();
    if (!ADDRESS.test(a)) {
      setInputError("That doesn't look like a Solana token address.");
      return;
    }
    router.push(`/token/${a}`);
  }

  return (
    <div className="stack">
      <MockBanner on={mock} />
      <section className="hero">
        <h1>Want a token? Bide first.</h1>
        <p className="lead">
          Set the money aside, let Bide watch the token while you wait, then decide with the facts in front of you.
        </p>
        <p className="stat">
          68.7% of 18.67 million Pump.fun tokens made their last bonding-curve trade on the day they launched.{" "}
          <span className="muted">Source: CoinGecko study, Jan 2024 to Jun 2026.</span>
        </p>
      </section>

      <form className="card search" onSubmit={go}>
        <label htmlFor="mint">Paste a token address</label>
        <div className="row">
          <input
            id="mint"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setInputError(null);
            }}
            placeholder="e.g. DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit">Look it up</button>
        </div>
        <ErrorNote message={inputError} />
      </form>

      <YourBides />

      <section className="card">
        <h2>Trending now on Solana</h2>
        <p className="muted small">From CoinGecko&apos;s trending pools, with SOL, stablecoins and staked SOL left out.</p>
        <ErrorNote message={loadError} />
        {!tokens && !loadError && <p className="muted">Loading…</p>}
        {tokens && tokens.length === 0 && <p className="muted">Nothing trending right now.</p>}
        {tokens && tokens.length > 0 && (
          <ul className="list">
            {tokens.map((t) => (
              <li key={t.mint}>
                <Link href={`/token/${t.mint}`} className="list-row">
                  <span className="sym">
                    {t.imageUrl ? <img src={t.imageUrl} alt="" width={24} height={24} /> : <span className="dot" />}
                    <strong>{t.symbol}</strong> <span className="muted">{t.name}</span>
                  </span>
                  <span>{usd(t.priceUsd)}</span>
                  <span className={t.change24hPercent === null ? "muted" : t.change24hPercent >= 0 ? "up" : "down"}>
                    {percent(t.change24hPercent)}
                  </span>
                  <span className="muted small">liq {usd(t.liquidityUsd)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Attribution />
    </div>
  );
}
