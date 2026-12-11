"use client";
import { cluster } from "@/lib/solana/config";

/** The network pill, always shown: "mainnet", "devnet" or "localnet". */
export default function ClusterTag() {
  const c = cluster();
  return (
    <span className={`pill${c === "mainnet" ? "" : " test"}`} title={c === "mainnet" ? "Solana mainnet" : `Solana ${c}: test money only`}>
      <span className="dot" />
      {c}
    </span>
  );
}
