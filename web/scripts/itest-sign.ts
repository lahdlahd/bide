// Signs a message the way a wallet's signMessage does (ed25519), for the chain tests.
import { createPrivateKey, sign } from "node:crypto";
import type { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

export function signMessage(kp: Keypair, message: string): string {
  const seed = Buffer.from(kp.secretKey.slice(0, 32));
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
  const key = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  return bs58.encode(sign(null, Buffer.from(message, "utf8"), key));
}
