"use client";
// "Notify me when the wait ends": turns on Web Push for one bide in this browser.
// The notifications come from the watcher, so they arrive with the tab closed.
// Turning them on asks the owner's wallet to sign a short message (free, no
// transaction), so only the owner can choose which browsers get the alerts.
// Where the browser can't do push, the app shows one banner instead (AlertsBanner).
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import bs58 from "bs58";
import { Bell, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { shortAddress } from "@/lib/format";
import { pushSupport } from "@/lib/push-support";
import { alertsMessage } from "@/lib/wallet-auth";
import { Spinner } from "./ui";

type State = "loading" | "hidden" | "off-server" | "blocked" | "off" | "on" | "busy";

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
}

export default function AlertsToggle({ id, owner }: { id: string; owner: string }) {
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState<string | null>(null);
  // Which step a "busy" press is waiting on, and whether it has waited long enough
  // to show the hint. Edge (and Chrome's quiet mode) can hide the permission
  // question as a small icon in the address bar, so people wait on nothing.
  const [step, setStep] = useState<"browser" | "wallet" | null>(null);
  const [slow, setSlow] = useState(false);
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const isOwner = wallet.publicKey?.toBase58() === owner;

  useEffect(() => {
    (async () => {
      if (pushSupport() !== "supported") return setState("hidden"); // the app-wide banner covers this
      if (!VAPID) return setState("off-server");
      if (Notification.permission === "denied") return setState("blocked");
      try {
        const reg = await registration();
        const sub = await reg.pushManager.getSubscription();
        if (!sub) return setState("off");
        const r = await fetch(`/api/snapshot/${id}/push?endpoint=${encodeURIComponent(sub.endpoint)}`);
        const j = await r.json();
        setState(j.pushReady === false ? "off-server" : j.subscribed ? "on" : "off");
      } catch {
        setState("off");
      }
    })();
  }, [id]);

  useEffect(() => {
    setSlow(false);
    if (state !== "busy" || step !== "browser") return;
    const t = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(t);
  }, [state, step]);

  async function turnOn() {
    setError(null);
    if (!wallet.publicKey) return setVisible(true);
    if (!isOwner) return setError(`Connect the wallet that started this bide (${shortAddress(owner)}) to get its alerts.`);
    if (!wallet.signMessage) return setError("This wallet can't sign messages, so it can't turn on alerts.");
    setState("busy");
    setStep(Notification.permission === "granted" ? "wallet" : "browser");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "blocked" : "off");
      const reg = await registration();
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) }));
      setStep("wallet");
      const at = Math.floor(Date.now() / 1000);
      const signed = await wallet.signMessage(new TextEncoder().encode(alertsMessage(id, sub.endpoint, at)));
      const r = await fetch(`/api/snapshot/${id}/push`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), signature: bs58.encode(signed), at }),
      });
      if (!r.ok) throw new Error((await r.json()).error || "Couldn't turn alerts on.");
      setState("on");
    } catch (e) {
      setError((e as Error).message);
      setState("off");
    } finally {
      setStep(null);
    }
  }

  async function turnOff() {
    setError(null);
    setState("busy");
    try {
      const sub = await (await registration()).pushManager.getSubscription();
      if (sub) {
        await fetch(`/api/snapshot/${id}/push`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      }
      setState("off");
    } catch (e) {
      setError((e as Error).message);
      setState("on");
    }
  }

  if (state === "hidden" || state === "loading") return null;
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {state === "on" && (
        <div className="row" style={{ gap: 10 }}>
          <span className="tag tag-sage">
            <BellRing size={14} strokeWidth={1.75} /> Alerts on
          </span>
          <button className="link-btn small" onClick={turnOff}>
            Turn off
          </button>
        </div>
      )}
      {(state === "off" || state === "busy") && (
        <button className="btn btn-secondary" onClick={turnOn} disabled={state === "busy"}>
          {state === "busy" ? <Spinner /> : <Bell size={18} strokeWidth={1.75} />}
          {state !== "busy"
            ? "Notify me when the wait ends"
            : step === "browser"
              ? "Allow notifications in your browser…"
              : "Approve in your wallet…"}
        </button>
      )}
      {state === "busy" && step === "browser" && slow && (
        <p className="caption">
          No question showing? Some browsers, Edge for one, hide it as a small bell icon at the left end of the address
          bar. Click it and choose Allow. Or open this site&apos;s settings from the padlock, set Notifications to Allow, then{" "}
          <button className="link-btn small" onClick={() => { setState("off"); setStep(null); }}>
            start again
          </button>
          .
        </p>
      )}
      {state === "blocked" && <p className="caption">Alerts are blocked for this site. Allow notifications in your browser&apos;s site settings.</p>}
      {state === "off-server" && <p className="caption">Alerts aren&apos;t set up on this server yet.</p>}
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
