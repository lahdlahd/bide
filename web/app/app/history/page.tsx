"use client";
// History for the connected wallet. An old ?wallet= link opens the read-only view.
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { Attribution } from "@/components/Bits";
import { useWalletData } from "@/components/WalletData";
import { HistoryList } from "@/components/WalletPages";

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function WalletLink() {
  const params = useSearchParams();
  const router = useRouter();
  const w = params.get("wallet");
  useEffect(() => {
    if (w && ADDRESS.test(w)) router.replace(`/app/wallet/${w}#history`);
  }, [w, router]);
  return null;
}

export default function Page() {
  const state = useWalletData();
  return (
    <div className="stack">
      <Suspense fallback={null}>
        <WalletLink />
      </Suspense>
      <div>
        <h1>History</h1>
        <p className="mist">Every bide you&apos;ve made, and how each decision turned out 24 hours later.</p>
      </div>
      <HistoryList state={state} />
      <Attribution />
    </div>
  );
}
