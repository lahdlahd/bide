"use client";
// Anyone's bides, read only: open bides, vault and history for one address.
// Judges use it with the demo wallet (NEXT_PUBLIC_DEMO_WALLET). No buttons act.
import { Eye } from "lucide-react";
import { useParams } from "next/navigation";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useWallet } from "@solana/wallet-adapter-react";
import { Attribution, ErrorNote } from "@/components/Bits";
import { useWalletView } from "@/components/WalletData";
import { BidesView, HistoryList, VaultView } from "@/components/WalletPages";
import { shortAddress } from "@/lib/format";
import { explorerAddress } from "@/lib/solana/config";

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export default function Page() {
  const { address } = useParams<{ address: string }>();
  const ok = ADDRESS.test(address);
  const state = useWalletView(ok ? address : null);
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();

  if (!ok) return <ErrorNote message="That doesn't look like a Solana wallet address." />;
  return (
    <div className="stack">
      <div className="banner violet">
        <Eye size={18} strokeWidth={1.75} />
        <span className="grow">
          Viewing <span className="mono">{shortAddress(address)}</span> — read only. Connect your own wallet to start a bide.
        </span>
        {!publicKey && (
          <button className="btn btn-ghost" onClick={() => setVisible(true)}>
            Connect wallet
          </button>
        )}
      </div>
      <div>
        <h1>Wallet {shortAddress(address)}</h1>
        <p className="small">
          <a href={explorerAddress(address)} target="_blank" rel="noreferrer">
            View on Solana explorer
          </a>
        </p>
      </div>
      <section className="stack" id="bides">
        <h2>Open bides</h2>
        <BidesView state={state} readOnly />
      </section>
      <section className="stack" id="vault">
        <h2>Vault</h2>
        <VaultView state={state} readOnly />
      </section>
      <section className="stack" id="history">
        <h2>History</h2>
        <HistoryList state={state} readOnly />
      </section>
      <Attribution />
    </div>
  );
}
