import { json } from "@/lib/http";
import { tokenMarket } from "@/lib/coingecko";
import { rateLimit } from "@/lib/ratelimit";
import { programId, usdcMint } from "@/lib/solana/config";
import { checkTx, readBide } from "@/lib/solana/server";
import { checkSettle } from "@/lib/solana/verify";
import { loadSnapshot, saveSnapshot } from "@/lib/store";
import type { Decision, DecisionKind } from "@/lib/types";

const KINDS: DecisionKind[] = ["buy", "walk", "cancel", "extend"];
const sigOk = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(s);

// Records what the user chose, after checking the transaction on chain: the
// owner signed it, and it ran the Bide instruction for this bide. The decision
// itself is worked out from that instruction, not taken from the browser.
// Day 5's history reads these.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(req, "write");
  if (limited) return limited;
  const { id } = await ctx.params;
  const snap = await loadSnapshot(id);
  if (!snap?.vault) return json({ error: "No vault for that snapshot." }, 404);
  const vault = snap.vault;

  let claimed: DecisionKind;
  let signatures: string[];
  try {
    const body = (await req.json()) as { kind?: unknown; signatures?: unknown };
    claimed = body.kind as DecisionKind;
    signatures = Array.isArray(body.signatures) ? body.signatures.map(String) : [];
  } catch {
    return json({ error: "Send JSON with kind and signatures." }, 400);
  }
  if (!KINDS.includes(claimed) || signatures.length < 1 || signatures.length > 2 || !signatures.every(sigOk) || signatures[0] === signatures[1])
    return json({ error: "That decision doesn't look right." }, 400);
  if (claimed !== "buy" && signatures.length !== 1) return json({ error: "Only Buy now can have two transactions." }, 400);
  if (snap.decisions?.some((d) => d.signatures.some((s) => signatures.includes(s)))) return json(snap);

  const usdc = usdcMint().toBase58();
  const first = await checkTx(signatures[0], vault.owner, snap.mint, usdc).catch(() => null);
  if (!first) return json({ error: "Couldn't find that transaction on chain yet. Try again in a moment." }, 404);

  // After a Bide again the wait ends later than when the bide was linked.
  const unlockAt = [...(snap.decisions ?? [])].reverse().find((d) => d.kind === "extend" && d.unlockAt)?.unlockAt ?? vault.unlockAt;
  const settled = checkSettle(first, programId().toBase58(), vault.owner, vault.bide, claimed, unlockAt);
  if (!settled.ok) return json({ error: settled.error }, 400);
  const kind = settled.kind;

  const stillOpen = await readBide(vault.bide, 1).catch(() => null);
  if (kind === "extend" ? !stillOpen : !!stillOpen) return json({ error: "The vault's state on chain doesn't match that decision." }, 400);

  const decision: Decision = { kind, at: new Date((first.blockTime ?? Date.now() / 1000) * 1000).toISOString(), signatures, priceUsd: null };
  if (settled.unlockAt) decision.unlockAt = settled.unlockAt;
  try {
    decision.priceUsd = (await tokenMarket(snap.mint)).priceUsd;
  } catch {
    // The price is a nice-to-have here; history can fill it from OHLCV later.
  }
  if (kind === "buy") {
    // One transaction: the release and the swap together. Two: the release, then a separate swap.
    const swap = signatures.length === 2 ? await checkTx(signatures[1], vault.owner, snap.mint, usdc).catch(() => null) : first;
    if (!swap?.ok) return json({ error: "The swap transaction didn't go through." }, 400);
    if (!swap.signers.includes(vault.owner)) return json({ error: "The swap wasn't signed by the bide's owner." }, 400);
    if (!(swap.tokenDelta && swap.tokenDelta > 0)) return json({ error: "The swap didn't add any of this token to the owner's wallet." }, 400);
    if (swap !== first && (swap.blockTime ?? 0) < (first.blockTime ?? 0)) return json({ error: "The swap happened before the release." }, 400);
    decision.tokensReceived = swap.tokenDelta;
    // In one transaction the USDC comes back and goes straight out, so the net change is zero; use the vault amount.
    decision.usdcSpent = signatures.length === 2 ? (swap.usdcDelta === null ? null : -swap.usdcDelta) : vault.amountUsdc;
  }
  snap.decisions = [...(snap.decisions ?? []), decision];
  await saveSnapshot(snap);
  return json(snap, 201);
}
