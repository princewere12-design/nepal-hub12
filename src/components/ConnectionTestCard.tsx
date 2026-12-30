"use client";

import { useState } from "react";
import { Gauge, Loader2, Wifi } from "lucide-react";

interface PingResult {
  avgMs: number;
  minMs: number;
  maxMs: number;
  jitterMs: number;
  rating: "Excellent" | "Good" | "Fair" | "Poor";
  note: string;
}

export function ConnectionTestCard() {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<PingResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const runTest = async () => {
    setTesting(true);
    setErr(null);
    const samples: number[] = [];

    try {
      for (let i = 0; i < 5; i++) {
        const start = performance.now();
        const res = await fetch(`/api/status?t=${Date.now()}_${i}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Server unreachable");
        await res.text();
        samples.push(Math.round(performance.now() - start));
      }

      const avg = Math.round(
        samples.reduce((sum, n) => sum + n, 0) / samples.length
      );
      const min = Math.min(...samples);
      const max = Math.max(...samples);
      const jitter = max - min;

      let rating: PingResult["rating"] = "Excellent";
      let note = "Smooth 60 FPS cloud gaming expected!";
      if (avg > 220 || jitter > 140) {
        rating = "Poor";
        note = "High latency detected. Move closer to Wi-Fi before booking.";
      } else if (avg > 140 || jitter > 80) {
        rating = "Fair";
        note = "Playable, though 5 GHz Wi-Fi is recommended for lowest lag.";
      } else if (avg > 85) {
        rating = "Good";
        note = "Great responsiveness for mobile browser gameplay.";
      }

      setResult({ avgMs: avg, minMs: min, maxMs: max, jitterMs: jitter, rating, note });
    } catch {
      setErr("Could not complete ping test. Check your internet connection.");
    } finally {
      setTesting(false);
    }
  };

  const badgeColor =
    result?.rating === "Excellent"
      ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
      : result?.rating === "Good"
      ? "border-[#00b8d4]/40 bg-[#00b8d4]/15 text-[#8ee8f5]"
      : result?.rating === "Fair"
      ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
      : "border-rose-400/40 bg-rose-500/15 text-rose-300";

  return (
    <section className="rounded-[20px] border border-[#333333] bg-[#171717] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[#333333] bg-[#1c1c1c] text-[#8ee8f5]">
            <Gauge className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-[18px] font-medium text-white">
              Test your connection first
            </h2>
            <p className="mt-0.5 text-[13px] text-[#a3a3a3]">
              Check real latency &amp; jitter from your device to CloudRig Nepal
              before booking a slot.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={testing}
          onClick={runTest}
          className="inline-flex h-11 items-center gap-2 rounded-[10px] border border-[#5c5c5c] bg-transparent px-5 text-[13px] font-medium text-white transition hover:border-[#00b8d4] hover:bg-[#00b8d4]/10 disabled:opacity-50"
        >
          {testing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Measuring...
            </>
          ) : (
            <>
              <Wifi className="h-4 w-4 text-[#8ee8f5]" />
              Run Speed &amp; Ping Test
            </>
          )}
        </button>
      </div>

      {err && <p className="mt-3 text-xs text-rose-300">{err}</p>}

      {result && (
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-[#a3a3a3]">
              Avg Ping
            </p>
            <p className="tabular mt-1 font-mono text-2xl font-semibold text-white">
              {result.avgMs}
              <span className="ml-1 text-xs text-[#a3a3a3]">ms</span>
            </p>
          </div>
          <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-[#a3a3a3]">
              Jitter
            </p>
            <p className="tabular mt-1 font-mono text-2xl font-semibold text-[#8ee8f5]">
              {result.jitterMs}
              <span className="ml-1 text-xs text-[#a3a3a3]">ms</span>
            </p>
          </div>
          <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-[#a3a3a3]">
              Range
            </p>
            <p className="tabular mt-1 font-mono text-base font-semibold text-[#e6e6e6]">
              {result.minMs}–{result.maxMs} ms
            </p>
          </div>
          <div className="flex flex-col justify-center rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3.5">
            <span
              className={`w-fit rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeColor}`}
            >
              {result.rating}
            </span>
            <p className="mt-1.5 text-[11px] leading-snug text-[#d1d1d1]">
              {result.note}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
