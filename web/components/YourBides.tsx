"use client";
// Open bides for the connected wallet, read straight from the chain.
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { shortAddress } from "@/lib/format";
import { baseUnitsToUsdc, fetchBidesForOwner, type BideAccount } from "@/lib/solana/program";
import { countdown } from "./VaultPanel";

export default function YourBides() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [bides, setBides] = useState<(BideAccount & { snapshotId: string | null })[] | null>(null);
  const [error, setError] = useState(false);
  const now = Math.floor(Date.now() / 1000);

  useEffect(() => {
    if (!publicKey) return setBides(null);
    let stop = false;
    fetchBidesForOwner(connection, publicKey)
      .then((list) =>
        Promise.all(
          list.map(async (b) => {
            const r = await fetch(`/api/link/${b.address}`);
            return { ...b, snapshotId: r.ok ? ((await r.json()) as { snapshotId: string }).snapshotId : null };
          }),
        ),
      )
      .then((list) => !stop && setBides(list))
      .catch(() => !stop && setError(true));
    return () => {
      stop = true;
    };
  }, [connection, publicKey]);

  if (!publicKey || (!bides?.length && !error)) return null;
  return (
    <section className="card">
      <h2>Your open bides</h2>
      {error && <p className="muted small">Couldn&apos;t read your bides from Solana just now.</p>}
      <ul className="list">
        {bides?.map((b) => {
          const text = (
            <>
              <span>
                {baseUnitsToUsdc(b.amount)} USDC for <span className="mono">{shortAddress(b.targetMint)}</span>
              </span>
              <span className="muted small">{b.unlockAt > now ? `wait ends in ${countdown(b.unlockAt - now)}` : "wait is over"}</span>
            </>
          );
          return (
            <li key={b.address}>
              {b.snapshotId ? (
                <Link className="bide-row" href={`/watch/${b.snapshotId}`}>
                  {text}
                </Link>
              ) : (
                <div className="bide-row">{text}</div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="small">
        <Link href="/history">See past bides and how they turned out</Link>
      </p>
    </section>
  );
}
