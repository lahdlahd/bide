"use client";
// "Tell me when the wait ends": turns on Web Push for one bide in this browser.
// The notifications come from the watcher, so they arrive with the tab closed.
// Turning them on asks the owner's wallet to sign a short message (free, no
// transaction), so only the owner can choose which browsers get the alerts.
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import bs58 from "bs58";
import { useEffect, useState } from "react";
import { shortAddress } from "@/lib/format";
import { alertsMessage } from "@/lib/wallet-auth";

type State = "loading" | "unsupported" | "ios-home-screen" | "off-server" | "blocked" | "off" | "on" | "busy";

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}
function standalone() {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
}

export default function AlertsToggle({ id, owner }: { id: string; owner: string }) {
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState<string | null>(null);
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const isOwner = wallet.publicKey?.toBase58() === owner;

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        return setState(isIos() && !standalone() ? "ios-home-screen" : "unsupported");
      }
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

  async function turnOn() {
    setError(null);
    if (!wallet.publicKey) return setVisible(true);
    if (!isOwner) return setError(`Connect the wallet that owns this bide (${shortAddress(owner)}) to get its alerts.`);
    if (!wallet.signMessage) return setError("This wallet can't sign messages, so it can't turn on alerts.");
    setState("busy");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "blocked" : "off");
      const reg = await registration();
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) }));
      const at = Math.floor(Date.now() / 1000);
      const signed = await wallet.signMessage(new TextEncoder().encode(alertsMessage(id, sub.endpoint, at)));
      const r = await fetch(`/api/snapshot/${id}/push`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), signature: bs58.encode(signed), at }),
      });
      if (!r.ok) throw new Error((await r.json()).error || "Couldn't turn notifications on.");
      setState("on");
    } catch (e) {
      setError((e as Error).message);
      setState("off");
    }
  }

  async function turnOff() {
    setError(null);
    setState("busy");
    try {
      const sub = await (await registration()).pushManager.getSubscription();
      if (sub) {
        await fetch(`/api/snapshot/${id}/push`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
      }
      setState("off");
    } catch (e) {
      setError((e as Error).message);
      setState("on");
    }
  }

  return (
    <div className="alerts-toggle">
      {state === "loading" && <p className="muted small">Checking notifications…</p>}
      {state === "on" && (
        <p className="small">
          <span className="ok">Notifications are on.</span> Bide will tell you when the wait ends, or if something big changes, even with this tab closed.{" "}
          <button className="link" onClick={turnOff}>
            Turn off
          </button>
        </p>
      )}
      {(state === "off" || state === "busy") && (
        <button className="secondary" onClick={turnOn} disabled={state === "busy"}>
          {state === "busy" ? "Asking your browser and wallet…" : "Notify me when the wait ends"}
        </button>
      )}
      {state === "blocked" && <p className="muted small">Notifications are blocked for this site. Allow them in your browser&apos;s site settings to get alerts.</p>}
      {state === "ios-home-screen" && <p className="muted small">On iPhone, add Bide to your home screen (Share, then Add to Home Screen) to get notifications.</p>}
      {state === "unsupported" && <p className="muted small">This browser can&apos;t show notifications from websites. Chrome on desktop or Android can.</p>}
      {state === "off-server" && <p className="muted small">Notifications aren&apos;t set up on this server yet.</p>}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
