import "server-only";
import { createPublicKey, verify } from "node:crypto";
import bs58 from "bs58";
import { AUTH_MAX_AGE_SECONDS } from "./wallet-auth";

/** Checks an ed25519 signature by a Solana wallet (base58 address) over a UTF-8 message. */
export function verifyWalletSignature(owner: string, message: string, signatureBase58: string): boolean {
  try {
    const pub = bs58.decode(owner);
    const sig = bs58.decode(signatureBase58);
    if (pub.length !== 32 || sig.length !== 64) return false;
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(pub).toString("base64url") }, format: "jwk" });
    return verify(null, Buffer.from(message, "utf8"), key, Buffer.from(sig));
  } catch {
    return false;
  }
}

/** The signed time must be recent and not in the future (a minute of clock drift allowed). */
export function freshTime(at: unknown, now = Math.floor(Date.now() / 1000)): at is number {
  return typeof at === "number" && Number.isInteger(at) && at <= now + 60 && now - at <= AUTH_MAX_AGE_SECONDS;
}
