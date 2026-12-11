"use client";
// Wait length: 30 min · 1 hour · 6 hours · 24 hours · Custom (30 minutes to 72 hours).
// Used when starting a bide and for Bide again, with the same limits as the program.
import { useEffect, useState } from "react";
import { DEFAULT_WAIT_SECONDS, MAX_WAIT_SECONDS, MIN_WAIT_SECONDS, validWait, WAIT_PRESETS } from "@/lib/solana/program";
import { endsPhrase } from "@/lib/time";
import { useNow } from "./WalletData";

export const WAIT_RANGE_ERROR = "Choose between 30 minutes and 72 hours";

/** Seconds for a custom wait, or null if it's outside 30 minutes to 72 hours. */
export function customSeconds(value: string, unit: "minutes" | "hours"): number | null {
  const n = Number(value.trim());
  if (!value.trim() || !Number.isFinite(n) || n <= 0) return null;
  const s = Math.round(n * (unit === "hours" ? 3600 : 60));
  return s >= MIN_WAIT_SECONDS && s <= MAX_WAIT_SECONDS ? s : null;
}

export default function WaitPicker({
  onChange,
  disabled,
  showEnds = true,
  idPrefix = "wait",
}: {
  onChange: (seconds: number | null) => void;
  disabled?: boolean;
  showEnds?: boolean;
  idPrefix?: string;
}) {
  const [preset, setPreset] = useState<number | "custom">(DEFAULT_WAIT_SECONDS);
  const [value, setValue] = useState("2");
  const [unit, setUnit] = useState<"minutes" | "hours">("hours");
  const now = useNow(15_000);

  const seconds = preset === "custom" ? customSeconds(value, unit) : preset;
  useEffect(() => onChange(seconds !== null && validWait(seconds) ? seconds : null), [seconds, onChange]);

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="chips" role="group" aria-label="Wait">
        {WAIT_PRESETS.map((p) => (
          <button type="button" key={p.seconds} className="chip" aria-pressed={preset === p.seconds} onClick={() => setPreset(p.seconds)} disabled={disabled}>
            {p.label}
          </button>
        ))}
        <button type="button" className="chip" aria-pressed={preset === "custom"} onClick={() => setPreset("custom")} disabled={disabled}>
          Custom
        </button>
      </div>
      {preset === "custom" && (
        <div className="wait-row">
          <label htmlFor={`${idPrefix}-n`}>Wait for</label>
          <input
            id={`${idPrefix}-n`}
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={disabled}
            aria-invalid={seconds === null}
            aria-describedby={`${idPrefix}-err`}
          />
          <select value={unit} onChange={(e) => setUnit(e.target.value as "minutes" | "hours")} disabled={disabled} aria-label="Unit">
            <option value="minutes">minutes</option>
            <option value="hours">hours</option>
          </select>
        </div>
      )}
      {seconds === null ? (
        <p className="inline-error" id={`${idPrefix}-err`}>
          {WAIT_RANGE_ERROR}
        </p>
      ) : (
        showEnds && <p className="small">Your wait ends {endsPhrase(Math.floor(Date.now() / 1000) + seconds, now * 1000)}</p>
      )}
    </div>
  );
}
