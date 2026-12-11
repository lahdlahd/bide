"use client";
// Bide's own wallet button. Not connected: a sand "Connect wallet" that opens the
// wallet picker. Connected: a pill with the short address and a menu.
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { ChevronDown, Copy, ExternalLink, LogOut, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { shortAddress } from "@/lib/format";
import { explorerAddress } from "@/lib/solana/config";
import { useToast } from "./ui";

export default function WalletButton() {
  const { publicKey, disconnect, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const toast = useToast();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!mounted) return <span className="skel wallet-skel" aria-hidden />;

  if (!publicKey) {
    return (
      <button className="btn btn-primary btn-sm" onClick={() => setVisible(true)} disabled={connecting}>
        {connecting ? "Connecting…" : "Connect wallet"}
      </button>
    );
  }

  const address = publicKey.toBase58();
  return (
    <div className="menu-wrap" ref={ref}>
      <button className="wallet-pill" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <Wallet size={16} strokeWidth={1.75} />
        {shortAddress(address)}
        <ChevronDown size={14} strokeWidth={1.75} />
      </button>
      {open && (
        <div className="menu" role="menu">
          <button
            role="menuitem"
            onClick={async () => {
              await navigator.clipboard?.writeText(address).catch(() => {});
              toast("Address copied");
              setOpen(false);
            }}
          >
            <Copy size={16} strokeWidth={1.75} /> Copy address
          </button>
          <a role="menuitem" href={explorerAddress(address)} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            <ExternalLink size={16} strokeWidth={1.75} /> View on explorer
          </a>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              disconnect().catch(() => {});
            }}
          >
            <LogOut size={16} strokeWidth={1.75} /> Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
