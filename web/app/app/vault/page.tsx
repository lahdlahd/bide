"use client";
import { useWalletData } from "@/components/WalletData";
import { VaultView } from "@/components/WalletPages";

export default function Page() {
  const state = useWalletData();
  return (
    <div className="stack">
      <div>
        <h1>Vault</h1>
        <p className="mist">The USDC you have set aside, and when each bide unlocks.</p>
      </div>
      <VaultView state={state} />
    </div>
  );
}
