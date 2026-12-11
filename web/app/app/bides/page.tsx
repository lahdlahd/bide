"use client";
import { useWalletData } from "@/components/WalletData";
import { BidesView } from "@/components/WalletPages";

export default function Page() {
  const state = useWalletData();
  return (
    <div className="stack">
      <div>
        <h1>My bides</h1>
        <p className="mist">Every bide you have open, with the ones ready for a decision first.</p>
      </div>
      <BidesView state={state} />
    </div>
  );
}
