"use client";
// One banner, shown once in the app, where this browser can't get alerts.
import { BellRing, Copy, X } from "lucide-react";
import { useEffect, useState } from "react";
import { pushSupport, type PushSupport } from "@/lib/push-support";
import { useToast } from "./ui";

const KEY = "bide:alerts-banner-closed";

export default function AlertsBanner() {
  const [support, setSupport] = useState<PushSupport>("supported");
  const [closed, setClosed] = useState(true);
  const toast = useToast();

  useEffect(() => {
    setSupport(pushSupport());
    setClosed(sessionStorage.getItem(KEY) === "1");
  }, []);

  if (support === "supported" || closed) return null;
  return (
    <div className="banner" role="status" style={{ marginBottom: 20 }}>
      <BellRing size={18} strokeWidth={1.75} className="sand" />
      <span className="grow">
        {support === "ios-home-screen"
          ? "Alerts need Bide on your home screen. In Safari, tap Share, then Add to Home Screen, and open Bide from there."
          : "Alerts need Chrome. Open Bide in Chrome to get a notification when your wait ends."}
      </span>
      <button
        className="btn btn-secondary btn-sm"
        onClick={async () => {
          await navigator.clipboard?.writeText(window.location.href).catch(() => {});
          toast("Link copied");
        }}
      >
        <Copy size={16} strokeWidth={1.75} /> Copy link
      </button>
      <button
        className="icon-btn"
        aria-label="Hide this"
        onClick={() => {
          sessionStorage.setItem(KEY, "1");
          setClosed(true);
        }}
      >
        <X size={16} strokeWidth={1.75} />
      </button>
    </div>
  );
}
