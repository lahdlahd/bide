"use client";
// The in-app bell: wait over, big changes, scores ready. Items come from the
// wallet's state on every load (so the bell works with the background job down,
// and in a wallet's in-app browser); which ones are read is kept in this
// browser, per wallet. The list never depends on Web Push: where push isn't
// available, the panel only adds a small footer line about it.
//
// On phones the panel is a full-screen sheet. It is drawn into <body> through
// a portal, because the top bar's backdrop blur makes it the box that
// position: fixed measures against, which squeezed the sheet into the bar.
import { Bell as BellIcon, CircleCheck, Copy, Hourglass, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { readKey, type BellItem } from "@/lib/bell";
import { pushSupport } from "@/lib/push-support";
import { ago } from "@/lib/time";
import { useToast } from "./ui";
import { useWalletData } from "./WalletData";

const SHEET_QUERY = "(max-width: 767px)";

interface Store {
  read: string[];
  seen: Record<string, number>; // first time this browser saw each item (unix seconds)
}

function load(owner: string): Store {
  try {
    const s = JSON.parse(localStorage.getItem(readKey(owner)) || "{}");
    return { read: Array.isArray(s.read) ? s.read : [], seen: s.seen && typeof s.seen === "object" ? s.seen : {} };
  } catch {
    return { read: [], seen: {} };
  }
}
function save(owner: string, s: Store) {
  try {
    localStorage.setItem(readKey(owner), JSON.stringify({ read: s.read.slice(-300), seen: s.seen }));
  } catch {
    // private mode: read marks just won't stick
  }
}

const ICON = { "wait-over": Hourglass, alert: TriangleAlert, score: CircleCheck } as const;
const COLOR = { "wait-over": "var(--sand)", alert: "var(--coral)", score: "var(--sage)" } as const;

export default function Bell() {
  const { owner, data } = useWalletData();
  const [open, setOpen] = useState(false);
  const [store, setStore] = useState<Store>({ read: [], seen: {} });
  const [push, setPush] = useState<string>("supported");
  const [sheet, setSheet] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  useEffect(() => setPush(pushSupport()), []);
  useEffect(() => {
    const mq = window.matchMedia(SHEET_QUERY);
    const on = () => setSheet(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // While the full-screen sheet is open, the page behind it shouldn't scroll.
  useEffect(() => {
    if (!open || !sheet) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [open, sheet]);
  useEffect(() => {
    if (owner) setStore(load(owner));
  }, [owner]);

  // Remember when each item first showed up, so "2h ago" stays put.
  const items: BellItem[] = useMemo(() => (data?.bell ?? []).map((i) => ({ ...i, at: Math.min(i.at, store.seen[i.id] ?? i.at) })), [data, store.seen]);
  useEffect(() => {
    if (!owner || !data) return;
    const fresh = data.bell.filter((i) => store.seen[i.id] === undefined);
    if (!fresh.length) return;
    const next = { ...store, seen: { ...store.seen } };
    for (const i of fresh) next.seen[i.id] = i.at;
    setStore(next);
    save(owner, next);
  }, [owner, data, store]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!owner) return null;
  const unread = items.filter((i) => !store.read.includes(i.id));

  function markRead(ids: string[]) {
    if (!owner) return;
    const next = { ...store, read: [...new Set([...store.read, ...ids])] };
    setStore(next);
    save(owner, next);
  }

  const panel = (
    <div className={`bell-panel${sheet ? " sheet" : ""}`} role="dialog" aria-label="Notifications" aria-modal={sheet || undefined} ref={panelRef}>
      <div className="bell-head">
        <strong>Notifications</strong>
        <div className="row" style={{ gap: 4 }}>
          {unread.length > 0 && (
            <button className="link-btn small" onClick={() => markRead(items.map((i) => i.id))}>
              Mark all as read
            </button>
          )}
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>
      {items.length === 0 ? (
        <div className="empty">
          <CircleCheck className="empty-art" size={32} strokeWidth={1.5} />
          <p>You&apos;re all caught up.</p>
        </div>
      ) : (
        <ul className="bell-list">
          {items.map((i) => {
            const Icon = ICON[i.kind];
            const isUnread = !store.read.includes(i.id);
            return (
              <li key={i.id}>
                <Link
                  className={`bell-item${isUnread ? " unread" : ""}`}
                  href={i.href}
                  onClick={() => {
                    markRead([i.id]);
                    setOpen(false);
                  }}
                >
                  <span className="ico" style={{ color: COLOR[i.kind] }}>
                    <Icon size={18} strokeWidth={1.75} />
                  </span>
                  <span>
                    <span style={{ display: "block" }}>{i.text}</span>
                    <span className="caption">{ago(i.at)}</span>
                  </span>
                  {isUnread ? <span className="unread-dot" aria-label="Unread" /> : <span />}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {push !== "supported" && (
        <div className="bell-foot">
          <span className="muted">
            {push === "ios-home-screen"
              ? "Get alerts on your phone: add Bide to your home screen from Safari."
              : "Get alerts on your phone: open Bide in Chrome."}
          </span>
          <button
            className="link-btn small"
            onClick={async () => {
              await navigator.clipboard?.writeText(window.location.href).catch(() => {});
              toast("Link copied");
            }}
          >
            <Copy size={14} strokeWidth={1.75} /> Copy link
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="menu-wrap" ref={ref}>
      <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label={`Notifications${unread.length ? `, ${unread.length} unread` : ""}`} aria-expanded={open}>
        <BellIcon size={20} strokeWidth={1.75} />
        {unread.length > 0 && <span className="bell-count">{unread.length > 9 ? "9+" : unread.length}</span>}
      </button>
      {open && (sheet ? createPortal(panel, document.body) : panel)}
    </div>
  );
}
