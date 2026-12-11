"use client";
import { cluster } from "@/lib/solana/config";

export default function ClusterTag() {
  const c = cluster();
  return c === "mainnet" ? null : <span className="tag warn">{c}</span>;
}
