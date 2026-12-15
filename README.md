# Bide

**Want a token? Bide first.** Bide is a wait-before-you-buy app for Solana. You set aside up to
25 USDC in an on-chain vault for the token you want, pick a wait (30 minutes to 72 hours), and Bide
watches the token with CoinGecko data while you wait. When the wait ends you get a notification and
a plain summary of what changed since you wanted it, then you choose: **Buy now** (the vault pays
for a Jupiter swap in the same transaction), **Walk away** (the USDC comes back), or **Bide again**.
History scores every decision by the price 24 hours later, both the money it saved and the money it
missed.

Built for the Long Tail hackathon (CoinGecko API x Superteam), Consumer Apps track.

- **Live app:** https://bide-gamma.vercel.app
- **Demo video:** https://youtu.be/HKa4XLVgfeU
- **Demo wallet (read only, no wallet needed):** https://bide-gamma.vercel.app/app/wallet/Dmih8opm8K5SqCcNsw27B94CWd5w6b1G4Pp7dCf3abmX

**Unaudited hackathon build.** The vault runs on Solana mainnet and the program caps each deposit
at 25 USDC. Bide is a speed bump, not a prison: you can still buy the token somewhere else. It just
gives you a pause and the facts. Strict mode is there if you want a harder rule inside Bide.

## On Solana mainnet

| | |
| --- | --- |
| Program ID | [`66c977aF2AowCzKL64Sf5GeGmq3sBNGh5pcQzo7cyL5p`](https://solscan.io/account/66c977aF2AowCzKL64Sf5GeGmq3sBNGh5pcQzo7cyL5p) |
| Deployed | Dec 12, 2026, slot 480720752 (SBPF v3 build, sha256 `1e06884940d38ff52fbb37e728d5d66ac688baaa01071dc064867e9acf65b71b`) |
| Upgrade authority | `3fso81cX11uvEtcND61WG7StL2cb5sugDJDg61uD7Hhz` (a Bide-only deploy wallet) |
| USDC | Circle's mainnet USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, 25 USDC cap per bide |

### First real bides (demo wallet, Dec 12)

| Bide | Lock | Decision | Score 24 h later |
| --- | --- | --- | --- |
| 1 USDC on BEAT, 30-minute wait | [lock tx](https://solscan.io/tx/m53aYJ33xrSBWmgUsb911ymVRJaPaJJk2iiCj9QZBocKH6QsSdk8RLP6oJ8bzR49i985WcH2b3hgj9W4dq81AkP) | [Walk away](https://solscan.io/tx/2povU1DBi7BHg8cBUv2mxwZv63ZJfQNyyNnoVU7hCyoPpHYaFCr6hKFY4d3gPmsdJZMSzqsFdrUH2VQ8W6X8tgjV): USDC back to the wallet | BEAT fell 76.7%: saved $0.77 |
| 2 USDC on Cephalon, 30-minute wait | [lock tx](https://solscan.io/tx/5EyUusA5zHvpUMAj8KdkeqXXwASwPbXrSHUVoiZoieuaFbb2wPnZuU3FaAktJN98J8Qg5QtMTA8qrb1gfdUEbZeX) | [Buy now](https://solscan.io/tx/rXFbg4LwPkeRWBdcUR2qHKsFZN28Zo5udoreEJJtfEegszvSJAHZBmQMhntVgJdPt3iTJW8154172Nwp5Ui4nL4): release plus Jupiter swap in one transaction, 1,335,989 Cephalon received | Worth $1.69: down $0.31 |

Bide accounts: BEAT [`BDqoYqqvY53VhMG5gvTorUw8SpWQXHKVWRBTjccqnwiz`](https://solscan.io/account/BDqoYqqvY53VhMG5gvTorUw8SpWQXHKVWRBTjccqnwiz), Cephalon [`eqQV2gd7zBEsAxcgbuPKtVz2ys45TG7dxqPYKVyZufP`](https://solscan.io/account/eqQV2gd7zBEsAxcgbuPKtVz2ys45TG7dxqPYKVyZufP).

## Try it

You need a Solana wallet (Phantom, Solflare or Backpack) with at least **1 USDC** and about
**0.01 SOL** for fees and the vault's rent. The rent comes back when the bide closes.

1. Open the app, pick a trending token or paste a token address, then set aside 2 USDC with the shortest wait (30 min).
2. Turn on "Notify me when the wait ends" (Chrome on Android or desktop; on an iPhone, add Bide
   to the Home Screen first). The bell in the app shows the same alerts anywhere.
3. When the wait ends, open the notification, read "Time to decide", and pick Buy now, Walk away
   or Bide again. Cancel works any time unless strict mode is on.
4. Open **History** a day later to see how the decision turned out.

Or look without a wallet: the landing page links to the demo wallet's bides, read only, at
`/app/wallet/<address>`.

## Screenshots

Taken from the live app on mainnet, Dec 15.

| Landing page | History, scored both ways |
| --- | --- |
| ![Bide landing page](docs/screenshots/landing.png) | ![History of the demo wallet: walking away from BEAT saved $0.77, the Cephalon buy is down $0.31](docs/screenshots/history.png) |
| **A finished bide** | **What changed while you waited** |
| ![The BEAT bide after walking away, with the price chart since it was wanted](docs/screenshots/decision.png) | ![What changed for BEAT: price, liquidity, holders, top 10 share, mint and freeze authority, top holders selling and large sells](docs/screenshots/what-changed.png) |

# Program (`programs/bide/`)

## What it does

| Instruction | Who | When | Effect |
| --- | --- | --- | --- |
| `create_bide(bide_id, amount, wait, strict, target_mint)` | owner | any time | Checks the mint is mainnet USDC and amount is 1 base unit to 25 USDC, moves USDC into a vault owned by the bide PDA, sets `unlock_at` = now + `wait_seconds` (1,800 to 259,200: 30 minutes to 72 hours). |
| `cancel()` | owner | any time; with strict on, only after `unlock_at` | Sends the USDC back to the owner, closes the vault and the bide account (rent back to owner). |
| `extend(wait_seconds)` | owner | after `unlock_at` | "Bide again": new `unlock_at`, same 30 minutes to 72 hours limit, USDC stays in the vault. At most 3 times per bide. |
| `release()` | owner | after `unlock_at` | Sends the USDC back to the owner, closes the vault and the bide account. For Buy now, put this first and Jupiter's `/swap-instructions` after it in the same transaction. |

- PDAs: bide = `["bide", owner, bide_id (u64 LE)]`, vault = `["vault", bide]`.
- USDC can only go back to a USDC token account the owner controls. There is no admin key.
- Events for the watcher: `BideCreated`, `BideExtended`, `BideClosed` (`released` true for release, false for cancel).
- Errors: `ZeroAmount`, `OverCap`, `TargetIsUsdc`, `WrongMint`, `NotOwner`, `StillWaiting`, `StrictLocked`, `TooManyExtends`, `MathOverflow`, `WaitOutOfRange` (codes 6000 to 6009).

## Tests

```
cargo test
```

24 tests run the program against the real SPL Token program in `solana-program-test`, with a USDC
mint at the mainnet address and a clock that can be moved forward. All 24 pass, natively and on the
compiled program (checked Dec 11):

| Area | Tests |
| --- | --- |
| Create | moves USDC into the vault · allows exactly the 25 USDC cap · over cap fails · zero fails · USDC as the target fails · a non-USDC mint fails |
| Wait length | 29 minutes rejected · 30 minutes accepted · 72 hours accepted · 73 hours rejected · Bide again uses the same limits |
| Release | early release fails · release after the wait returns the USDC and closes both accounts · double release fails · wrong signer can't release · the owner can't send the payout to someone else's account |
| Cancel | works any time when not strict · strict cancel blocked until the wait ends · wrong signer can't cancel |
| Bide again | before the wait ends fails · keeps the USDC and sets a new unlock time · capped at three · wrong signer can't extend |
| Several bides | one wallet can hold several at once |

Run them against the compiled program too:

```
cargo build-sbf --arch v2
BPF_OUT_DIR=$PWD/target/deploy cargo test
```

Checked on Dec 11: all 24 pass on the compiled program (SBPF v2 build). The test runtime here (solana-program-test 3.1) can't load the default v3 build, so the v3 build was checked by deploying it to a local `solana-test-validator` (Agave 4.4.2), where it deployed cleanly.

**Deploy a v3 build.** Since Dec 2026 both devnet and mainnet refuse new SBPF v0, v1 and v2 programs
(feature SIMD-0500), and SBPF v3 is on. Build the file you deploy with `--arch v3`, using Solana/Agave
CLI 4.x (older 3.x tools can't read v3 files). Checked on Dec 11 with `solana feature status -um`.

## Build and deploy

```
anchor keys sync        # makes the program ID match your own program keypair
cargo build-sbf --manifest-path programs/bide/Cargo.toml --sbf-out-dir target/deploy --arch v3
solana program deploy target/deploy/bide.so --program-id target/deploy/bide-keypair.json -um
```

After deploying, consider `solana program set-upgrade-authority <PROGRAM_ID> --final` so nobody, you included, can change the program while it holds user funds. Only do this once you're sure the code is final.

### Upgrading from the Dec 11 program (wait of 30 minutes to 72 hours)

`create_bide` and `extend` now take the wait in seconds (a `u32`), so the web app only works with
the new program. The bide account itself didn't change, so open bides keep working after the
upgrade. Upgrade the devnet program in place with the same program ID and wallet:

```
solana program deploy target/deploy/bide.so --program-id target/deploy/bide-keypair.json -ud
```

(after building with `--features devnet`, or use the ready-built `bide-devnet.so` from the zip).
For mainnet, deploy the mainnet build (`bide-mainnet.so`) the same way with `-um`. Both ready-built
files carry the program ID `66c977aF2AowCzKL64Sf5GeGmq3sBNGh5pcQzo7cyL5p`; check them with
`sha256sum` against the values in `BUILDS.txt`.

### Devnet build (free testing)

`cargo build-sbf --manifest-path programs/bide/Cargo.toml --sbf-out-dir target/deploy --arch v3 --features devnet` builds a copy that takes Circle's devnet USDC
(`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`) in place of mainnet USDC. Deploy it with
`solana program deploy target/deploy/bide.so --program-id target/deploy/bide-keypair.json -ud` after `solana airdrop 2 -ud`. Tests pass the same way:
`cargo test --features devnet`. Never deploy the devnet build to mainnet.

# Web app (`web/`)

Next.js app. `/` is the landing page; the app itself is under `/app` (Home, My bides, Vault,
History, token pages, bide pages, and a read-only view of any wallet at `/app/wallet/<address>`).
It has the CoinGecko proxy, the snapshot, the "since you wanted it" panel and price chart,
wallet connect (Phantom, Solflare, Backpack), the USDC vault (lock, cancel, Walk away, Bide again),
Buy now through Jupiter, the watcher with Web Push alerts, the "time to decide" screen and history.

```
cd web
npm install
cp .env.example .env.local   # then fill it in (see below)
npm run dev                  # http://localhost:3000
npm test                     # Bide's rules, the program client and the Buy now transaction
```

With no CoinGecko key (or `COINGECKO_MOCK=1`) the app runs on made-up sample data and says so on
every page. Locking real USDC is switched off while it does.

Settings in `.env.local`:

| Setting | What it's for |
|---|---|
| `COINGECKO_API_KEY`, `COINGECKO_API_PLAN` | CoinGecko data (server only) |
| `NEXT_PUBLIC_SOLANA_CLUSTER` | `mainnet` (default) or `devnet`. Buy now is mainnet only. |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | RPC for the browser. A private one is more reliable than the public RPC. |
| `NEXT_PUBLIC_BIDE_PROGRAM_ID` | Your deployed program ID |
| `SOLANA_RPC_URL` | Optional server RPC, used to check bides before linking them |
| `JUPITER_API_KEY` | Buy now (server only). Free from Jupiter's developer portal. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Hosted database (or Vercel's `KV_REST_API_URL`, `KV_REST_API_TOKEN`). Without them, data goes to files in `BIDE_DATA_DIR`. |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push. Make the keys with `npm run vapid`. |
| `CRON_SECRET` | Protects `/api/cron/watch`. Any long random string. |
| `NEXT_PUBLIC_DEMO_WALLET` | The wallet you tested with. The landing page shows its numbers and links to its read-only view. |
| `NEXT_PUBLIC_DEMO_VIDEO_URL` | YouTube or Loom link to the demo video, shown on the landing page. |
| `NEXT_PUBLIC_GITHUB_URL`, `NEXT_PUBLIC_X_URL` | Footer links on the landing page (hidden when empty). |

## Hosted database

Snapshots, links, push subscriptions and the watcher's state live in Redis through Upstash's REST
API (`web/lib/kv.ts`). On Vercel, add an Upstash Redis store from the Marketplace and it fills in
`KV_REST_API_URL` and `KV_REST_API_TOKEN`. With neither set, everything goes to JSON files under
`BIDE_DATA_DIR`, which is fine on your own machine but not on Vercel.

## The watcher

`/api/cron/watch` checks every open bide once per call (`web/lib/watcher.ts` and `web/lib/watch-run.ts`):

- While the USDC is locked, it compares now with the snapshot every 5 minutes and sends each big
  change (the alert rules below) once.
- When the wait ends, it sends one "The wait is over" notification that opens the decision screen.
- 24 hours after the final decision (Buy now or Walk away), it records the token's price then, for
  the history page, and stops watching that bide. A cancelled bide stops at once and isn't scored.
- History also fills in any due 24-hour checks itself when it loads, so scores show even if the
  scheduler missed a run.

Call it every minute. Vercel's free plan only runs its own cron jobs once a day, so use a free
external scheduler. On cron-job.org:

1. Create a cron job with the URL `https://<your site>/api/cron/watch`, method GET, every 1 minute.
2. Under Advanced > Headers, add `Authorization` with the value `Bearer <CRON_SECRET>` (the same
   value as the `CRON_SECRET` setting on Vercel).
3. Save, then use "Test run": it should answer 200 with a list of checked bides. A 401 means the
   header doesn't match `CRON_SECRET`.

Locally, `npm run watcher` calls it every minute.

## Notifications

"Notify me when the wait ends" on the bide page turns on Web Push for that bide; once on it reads
"Alerts on". Where the browser can't do Web Push (for example inside a wallet's built-in browser),
the app shows one banner instead: "Alerts need Chrome. Open Bide in Chrome to get a notification
when your wait ends." with a Copy link button. On an iPhone, Safari only allows push after
"Add to Home Screen". The bell in the top bar shows the same three kinds of news in any browser:
a wait is over, a big change, a score is ready.

To test: open the site in Chrome on Android or desktop, start a 30-minute bide, turn alerts on,
close the tab, and wait. The scheduler above must be running. Turning alerts on asks the bide's wallet to sign a
short message (free, no transaction), so only the owner decides which browsers get them.

## Security

- The program has no admin key. Only the owner can settle or extend a bide, amounts are unsigned and
  capped at 25 USDC, and the USDC only goes back to the owner's own account.
- The server never trusts the browser about the chain. Linking a snapshot checks that the owner
  signed the create transaction and that its memo names that snapshot. Recording a decision checks
  that the owner signed the transaction and works out Cancel, Walk away, Buy now or Bide again from
  the instruction itself.
- API keys (CoinGecko, Jupiter, VAPID private key, Redis, cron secret) are only read in server-only
  code. Every API route has a per-IP rate limit, and every page sends security headers that stop
  framing. Token images are only shown from CoinGecko's own image hosts.

## The decision screen

When the wait is over, the waiting screen shows "Time to decide": what changed since the snapshot in
plain words, including what the USDC would be worth had you bought then, with Buy now, Walk away and
Bide again under it. The notification opens straight to it.

## How Solana is used

- **The vault.** "Lock" sends one `create_bide` transaction: the USDC moves into a token account
  owned by a program address for this bide, so only the owner's signature can get it out.
- **Cancel, Walk away, Bide again** call `cancel` and `extend`. The program enforces strict mode,
  the 25 USDC cap and the 3-round limit.
- **Buy now** is one versioned transaction: Bide's `release` first, then Jupiter's swap
  instructions (from Jupiter's Swap API `/build`), using Jupiter's address lookup tables. If the
  route is too big for one transaction, the app asks for two signatures: release, then swap.
- **Linking.** After the vault transaction lands, the server reads the bide account on chain and
  only links it to the snapshot if it's for the same token and was created right after it.
  Decisions (Buy now, Walk away, Cancel, Bide again) are recorded only after the server finds the
  transaction on chain.
- The app builds Bide's instructions by hand (`web/lib/solana/program.ts`), so it doesn't need
  Anchor's TypeScript client.

`npm run test:localnet` runs the app's program client against a local validator (instructions at
the top of `web/scripts/localnet.itest.ts`).
`web/scripts/watcher.itest.ts` adds the watcher and Web Push end to end: it subscribes a browser key
pair, sends real encrypted pushes to a stand-in push service and decrypts them.

## How CoinGecko API is used

All calls go through Bide's own `/api` routes, so the key stays on the server. Responses are cached
in memory for 20 seconds to 2 minutes depending on how fast the data changes.

| What the app shows | CoinGecko endpoint |
| --- | --- |
| Trending list (SOL, stablecoins and staked SOL removed) | `/onchain/networks/solana/trending_pools` |
| Price, liquidity, volume, top pool | `/onchain/networks/solana/tokens/{mint}?include=top_pools` |
| Mint and freeze authority, GT Score, holder count, top-10 share | `/onchain/networks/solana/tokens/{mint}/info` |
| Top holders and who sold (paid plans) | `/onchain/networks/solana/tokens/{mint}/top_holders` |
| Large sells (paid plans) | `/onchain/networks/solana/tokens/{mint}/trades` |
| Price chart since you wanted it | `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` |
| Watcher checks while you wait (alerts) | the same token, info, top holders and trades endpoints, every 5 minutes per open bide |
| Price 24 hours after a decision (history) | `/onchain/networks/solana/tokens/{mint}` if the watcher runs on time, otherwise `/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=15` |

On a Demo key, top holders and large sells show "need a paid CoinGecko plan" and everything else works.

## Bide's alert rules

These are Bide's own rules, not CoinGecko's. `web/lib/compare.ts` holds them, and the waiting screen
and the notifications both use it.

- Liquidity down 40% or more since the snapshot.
- A top-10 holder sells 25% or more of their holding.
- Mint or freeze authority changes.
- Price up or down 30% or more since the snapshot.
- A large sell is one of $1,000 or more, or 1% of the pool's money when you wanted it, whichever is bigger.

## History rule

Every bide is listed with its final decision, and the outcome is measured at one fixed point: the
token's price **24 hours after the decision** (from CoinGecko, the live price or the top pool's
15-minute candles). `web/lib/history.ts` holds the rule.

- **Walk away:** saved = amount x the price fall over those 24 hours (if it fell); missed = amount
  x the price rise (if it rose).
- **Buy now:** the tokens the swap actually gave you, valued at the 24-hour price, against the
  USDC that went in.
- **Cancel:** listed as "Cancelled · not scored".
- Both sides are always shown together: saved and missed for walking away, up and down for buying.
  The app states the rule on the History page.

The History page shows the connected wallet's bides, with one line counting every state
("X scored · Y waiting for the 24-hour check · Z still open · W cancelled (not scored)").
`/app/wallet/<address>` shows any wallet's bides, vault and history read only, since bides are
public on chain anyway. Old `/history?wallet=` links open that view.
