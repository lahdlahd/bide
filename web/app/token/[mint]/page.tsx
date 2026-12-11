"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Attribution, ErrorNote, MockBanner } from "@/components/Bits";
import LockForm from "@/components/LockForm";
import { count, percent, shortAddress, usd, safeImageUrl } from "@/lib/format";
import type { Authority, TokenMarket, TokenSafety } from "@/lib/types";

function authorityText(a: Authority, what: string) {
  if (a === "yes") return { text: `Someone can still ${what}`, cls: "down" };
  if (a === "no") return { text: "Renounced", cls: "up" };
  return { text: "Unknown", cls: "muted" };
}

export default function TokenPage() {
  const { mint } = useParams<{ mint: string }>();
  const [data, setData] = useState<{ market: TokenMarket; safety: TokenSafety; mock: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/token/${mint}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't load this token.");
        setData(j);
      })
      .catch((e) => setError(e.message));
  }, [mint]);

  if (!data) {
    return (
      <div className="stack">
        {error ? <ErrorNote message={error} /> : <p className="muted">Loading…</p>}
      </div>
    );
  }

  const { market: m, safety: s } = data;
  const mintA = authorityText(s.mintAuthority, "create new tokens");
  const freezeA = authorityText(s.freezeAuthority, "freeze your tokens");

  return (
    <div className="stack">
      <MockBanner on={data.mock} />
      <section className="card">
        <div className="token-head">
          {safeImageUrl(m.imageUrl) ? <img src={safeImageUrl(m.imageUrl)!} alt="" width={40} height={40} /> : <span className="dot big" />}
          <div>
            <h1>
              {m.symbol} <span className="muted">{m.name}</span>
            </h1>
            <p className="muted small mono">{shortAddress(m.mint)}</p>
          </div>
        </div>
        <dl className="grid">
          <div><dt>Price</dt><dd>{usd(m.priceUsd)}</dd></div>
          <div><dt>Liquidity</dt><dd>{usd(m.liquidityUsd)}</dd></div>
          <div><dt>24h volume</dt><dd>{usd(m.volume24hUsd)}</dd></div>
          <div><dt>Holders</dt><dd>{count(s.holderCount)}</dd></div>
          <div><dt>Top 10 hold</dt><dd>{percent(s.top10Percent, false)}</dd></div>
          <div><dt>GT Score</dt><dd>{s.gtScore === null ? "–" : Math.round(s.gtScore)}</dd></div>
          <div><dt>Mint authority</dt><dd className={mintA.cls}>{mintA.text}</dd></div>
          <div><dt>Freeze authority</dt><dd className={freezeA.cls}>{freezeA.text}</dd></div>
        </dl>
        {m.topPool && (
          <p className="muted small">
            Top pool: {m.topPool.name}
            {m.topPool.dex ? ` on ${m.topPool.dex}` : ""}
          </p>
        )}
      </section>

      <LockForm mint={m.mint} symbol={m.symbol} mock={data.mock} hasPrice={m.priceUsd !== null} />
      <Attribution />
    </div>
  );
}
