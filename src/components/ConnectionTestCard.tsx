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
      ? "border-cyan-400/40 bg-cyan-500/15 text-cyan-300"
      : result?.rating === "Fair"
      ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
      : "border-rose-400/40 bg-rose-500/15 text-rose-300";

  return (
    <section className="gaming-card mb-8 rounded-3xl p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#ff2e93]/25 to-[#00e5ff]/25 text-[#00e5ff] ring-1 ring-white/15">
            <Gauge className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Test Your Connection First
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Check real latency & jitter from your phone or PC to CloudRig.np
              before booking a slot.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={testing}
          onClick={runTest}
          className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#00e5ff]/40 bg-[#00e5ff]/12 px-5 text-xs font-bold uppercase tracking-wider text-[#8af4ff] transition hover:bg-[#00e5ff]/22 disabled:opacity-50"
        >
          {testing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Measuring...
            </>
          ) : (
            <>
              <Wifi className="h-4 w-4" />
              Run Speed & Ping Test
            </>
          )}
        </button>
      </div>

      {err && <p className="mt-3 text-xs text-rose-300">{err}</p>}

      {result && (
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-black/35 p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Avg Ping
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-white">
              {result.avgMs}
              <span className="ml-1 text-xs text-slate-400">ms</span>
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/35 p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Jitter
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-cyan-300">
              {result.jitterMs}
              <span className="ml-1 text-xs text-slate-400">ms</span>
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/35 p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Range
            </p>
            <p className="mt-1 font-mono text-base font-bold text-slate-200">
              {result.minMs}–{result.maxMs} ms
            </p>
          </div>
          <div className="flex flex-col justify-center rounded-2xl border border-white/10 bg-black/35 p-3.5">
            <span
              className={`w-fit rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeColor}`}
            >
              {result.rating}
            </span>
            <p className="mt-1.5 text-[11px] leading-snug text-slate-300">
              {result.note}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
