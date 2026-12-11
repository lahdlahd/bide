// Which Solana network the app talks to, read from NEXT_PUBLIC_* env vars so
// the browser and the server agree. Buy now only works on mainnet, because
// Jupiter's routes only exist there.
import { PublicKey } from "@solana/web3.js";

export type Cluster = "mainnet" | "devnet" | "localnet";

const MAINNET_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const DEVNET_USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

const DEFAULT_RPC: Record<Cluster, string> = {
  mainnet: "https://api.mainnet-beta.solana.com",
  devnet: "https://api.devnet.solana.com",
  localnet: "http://127.0.0.1:8899",
};

export function cluster(): Cluster {
  const c = (process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "mainnet").toLowerCase();
  return c === "devnet" || c === "localnet" ? c : "mainnet";
}

/** RPC the browser uses. The server can use its own (SOLANA_RPC_URL). */
export function rpcUrl(): string {
  return process.env.NEXT_PUBLIC_SOLANA_RPC_URL || DEFAULT_RPC[cluster()];
}

/** Placeholder until the program is deployed and the env var is set. */
const PLACEHOLDER_PROGRAM_ID = "AyoVLEKdWNEkZvs7KPvxEmYQQpA39GpTMT3XF2xvttQW";

export function programId(): PublicKey {
  return new PublicKey(process.env.NEXT_PUBLIC_BIDE_PROGRAM_ID || PLACEHOLDER_PROGRAM_ID);
}

/** USDC mint the program was built for: the devnet build uses Circle's devnet USDC. */
export function usdcMint(): PublicKey {
  if (process.env.NEXT_PUBLIC_USDC_MINT) return new PublicKey(process.env.NEXT_PUBLIC_USDC_MINT);
  return new PublicKey(cluster() === "devnet" ? DEVNET_USDC : MAINNET_USDC);
}

export const MAINNET_USDC_MINT = MAINNET_USDC;

export function explorerTx(sig: string): string {
  const c = cluster();
  if (c === "mainnet") return `https://solscan.io/tx/${sig}`;
  if (c === "devnet") return `https://solscan.io/tx/${sig}?cluster=devnet`;
  return `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${encodeURIComponent(rpcUrl())}`;
}

export function explorerAddress(address: string): string {
  const c = cluster();
  if (c === "mainnet") return `https://solscan.io/account/${address}`;
  if (c === "devnet") return `https://solscan.io/account/${address}?cluster=devnet`;
  return `https://explorer.solana.com/address/${address}?cluster=custom&customUrl=${encodeURIComponent(rpcUrl())}`;
}

export const canBuyNow = () => cluster() === "mainnet";

/** The wallet the landing page shows as the demo (read-only), if one is set. */
export function demoWallet(): string | null {
  const w = process.env.NEXT_PUBLIC_DEMO_WALLET || "";
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w) ? w : null;
}
