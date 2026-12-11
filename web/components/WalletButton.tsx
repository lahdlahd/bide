"use client";
import dynamic from "next/dynamic";

// The wallet button reads the browser's wallets, so it only renders in the browser.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton), {
  ssr: false,
  loading: () => <span className="wallet-placeholder" />,
});

export default function WalletButton() {
  return <WalletMultiButton />;
}
