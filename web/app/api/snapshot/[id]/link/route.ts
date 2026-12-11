import { json } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { cluster, programId, usdcMint } from "@/lib/solana/config";
import { baseUnitsToUsdc } from "@/lib/solana/program";
import { checkTx, readBide } from "@/lib/solana/server";
import { checkCreate } from "@/lib/solana/verify";
import { loadSnapshot, saveLink, saveSnapshot } from "@/lib/store";
import { isSolanaAddress } from "@/lib/coingecko";

/** How long after the snapshot the vault transaction may land. */
const MAX_GAP_SECONDS = 30 * 60;

// Ties a snapshot to the bide account that holds the USDC. The server reads
// the account itself, so a snapshot can only be linked to a real bide for the
// same token, created just after the snapshot. It also reads the transaction:
// the owner must have signed it, it must have created this bide, and it must
// carry a memo naming this snapshot, so nobody can tie their own snapshot to
// someone else's bide.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(req, "write");
  if (limited) return limited;
  const { id } = await ctx.params;
  const snap = await loadSnapshot(id);
  if (!snap) return json({ error: "No snapshot with that id." }, 404);
  if (snap.mock) return json({ error: "This snapshot uses sample data, so it can't hold real USDC." }, 400);

  let bide = "";
  let signature = "";
  try {
    const body = (await req.json()) as { bide?: unknown; signature?: unknown };
    bide = String(body.bide ?? "");
    signature = String(body.signature ?? "");
  } catch {
    return json({ error: "Send JSON with the bide address." }, 400);
  }
  if (!isSolanaAddress(bide) || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) return json({ error: "That bide address or signature doesn't look right." }, 400);
  if (snap.vault) return snap.vault.bide === bide ? json(snap) : json({ error: "This snapshot already has a vault." }, 409);

  let account;
  try {
    account = await readBide(bide);
  } catch {
    return json({ error: "Couldn't reach Solana to check the vault. Try again shortly." }, 502);
  }
  if (!account) return json({ error: "That bide isn't on chain (or it has already been closed)." }, 404);
  if (account.targetMint !== snap.mint) return json({ error: "That bide is for a different token." }, 400);
  const takenAt = Math.floor(Date.parse(snap.takenAt) / 1000);
  if (account.createdAt < takenAt - 120 || account.createdAt > takenAt + MAX_GAP_SECONDS)
    return json({ error: "That bide wasn't created right after this snapshot." }, 400);

  const tx = await checkTx(signature, account.owner, null, usdcMint().toBase58()).catch(() => undefined);
  if (tx === undefined) return json({ error: "Couldn't reach Solana to check the transaction. Try again shortly." }, 502);
  if (tx === null) return json({ error: "Couldn't find that transaction on chain yet. Try again in a moment." }, 404);
  const wrong = checkCreate(tx, programId().toBase58(), account.owner, bide, snap.id);
  if (wrong) return json({ error: wrong }, 400);

  snap.vault = {
    bide,
    owner: account.owner,
    amountUsdc: baseUnitsToUsdc(account.amount),
    strict: account.strict,
    createdAt: account.createdAt,
    unlockAt: account.unlockAt,
    signature,
    cluster: `${cluster()}:${usdcMint().toBase58().slice(0, 4)}`,
  };
  if (!(await saveLink(bide, snap.id, account.owner))) return json({ error: "That bide is already linked to another snapshot." }, 409);
  await saveSnapshot(snap);
  return json(snap, 201);
}
