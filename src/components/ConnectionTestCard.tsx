"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Download,
  Gauge,
  Loader2,
  RefreshCw,
  Server,
  Wifi,
} from "lucide-react";

type TestPhase = "idle" | "ping" | "download" | "host" | "done" | "error";

interface HostInfo {
  online: boolean;
  heartbeat_age_seconds: number | null;
  has_stream: boolean;
  region: string;
}

interface SpeedTestResult {
  avgMs: number;
  jitterMs: number;
  packetLossPct: number;
  downloadMbps: number;
  rating: "Excellent" | "Good" | "Fair" | "Poor";
  recommendedPreset: string;
  note: string;
  host: HostInfo | null;
}

function evaluateResult(
  packetLossPct: number,
  jitterMs: number,
  downloadMbps: number
): {
  rating: SpeedTestResult["rating"];
  recommendedPreset: string;
  note: string;
} {
  if (packetLossPct >= 30 || downloadMbps < 4) {
    return {
      rating: "Poor",
      recommendedPreset: "Low Latency (4.5 Mbps)",
      note: "Slow or unstable connection. Move closer to Wi-Fi before playing.",
    };
  }
  if (packetLossPct >= 15 || downloadMbps < 8) {
    return {
      rating: "Fair",
      recommendedPreset: "Low Latency 720p · 60 FPS",
      note: "Playable on Low Latency mode. Close background downloads for smoother play.",
    };
  }
  if (downloadMbps >= 18 && jitterMs <= 50 && packetLossPct === 0) {
    return {
      rating: "Excellent",
      recommendedPreset: "HD 1080p · 60 FPS",
      note: "Fast and stable connection — ready for crisp 1080p 60 FPS gameplay.",
    };
  }
  return {
    rating: "Good",
    recommendedPreset: "Balanced 720p · 60 FPS",
    note: "Solid speed and stability for smooth 720p 60 FPS browser gameplay.",
  };
}

export function ConnectionTestCard() {
  const [phase, setPhase] = useState<TestPhase>("idle");
  const [progressPct, setProgressPct] = useState(0);
  const [liveMbps, setLiveMbps] = useState<number | null>(null);
  const [result, setResult] = useState<SpeedTestResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const running = phase === "ping" || phase === "download" || phase === "host";

  const runTest = async () => {
    setPhase("ping");
    setProgressPct(5);
    setLiveMbps(null);
    setResult(null);
    setErr(null);

    try {
      // Warmup request to establish TLS / keep-alive (not counted)
      await fetch(`/api/speedtest?mode=ping&w=${Date.now()}`, {
        cache: "no-store",
      }).catch(() => {});

      // 6 quick zero-DB ping samples
      const totalSamples = 6;
      const samples: (number | null)[] = [];
      for (let i = 0; i < totalSamples; i++) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 3500);
        try {
          const t0 = performance.now();
          const res = await fetch(
            `/api/speedtest?mode=ping&s=${i}&t=${Date.now()}`,
            { cache: "no-store", signal: controller.signal }
          );
          if (!res.ok) throw new Error("Ping failed");
          await res.json();
          samples.push(Math.max(1, Math.round(performance.now() - t0)));
        } catch {
          samples.push(null);
        } finally {
          window.clearTimeout(timeout);
        }
        setProgressPct(Math.round(((i + 1) / totalSamples) * 40));
      }

      const validSamples = samples.filter((n): n is number => n !== null);
      if (validSamples.length === 0) {
        throw new Error("Could not reach server. Check your internet connection.");
      }

      const avgMs = Math.round(
        validSamples.reduce((sum, n) => sum + n, 0) / validSamples.length
      );
      let jitterSum = 0;
      let jitterPairs = 0;
      for (let i = 1; i < validSamples.length; i++) {
        jitterSum += Math.abs(validSamples[i] - validSamples[i - 1]);
        jitterPairs++;
      }
      const jitterMs = jitterPairs > 0 ? Math.round(jitterSum / jitterPairs) : 0;
      const packetLossPct = Math.round(
        ((totalSamples - validSamples.length) / totalSamples) * 100
      );

      // Real 2 MB uncompressible download speed test
      setPhase("download");
      const targetKb = 2048;
      const dlStart = performance.now();
      const dlRes = await fetch(
        `/api/speedtest?mode=download&size=${targetKb}&t=${Date.now()}`,
        { cache: "no-store" }
      );
      if (!dlRes.ok) throw new Error("Download test failed");

      let receivedBytes = 0;
      if (dlRes.body && typeof dlRes.body.getReader === "function") {
        const reader = dlRes.body.getReader();
        const totalExpected = targetKb * 1024;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            receivedBytes += value.byteLength;
            const elapsedSec = Math.max(0.05, (performance.now() - dlStart) / 1000);
            const mbpsNow = (receivedBytes * 8) / elapsedSec / 1_000_000;
            setLiveMbps(Number(mbpsNow.toFixed(1)));
            setProgressPct(40 + Math.min(50, Math.round((receivedBytes / totalExpected) * 50)));
          }
        }
      } else {
        const buf = await dlRes.arrayBuffer();
        receivedBytes = buf.byteLength;
      }

      const dlSeconds = Math.max(0.05, (performance.now() - dlStart) / 1000);
      const downloadMbps = Number(
        ((receivedBytes * 8) / dlSeconds / 1_000_000).toFixed(1)
      );
      setLiveMbps(downloadMbps);
      setProgressPct(92);

      // Check real host console status
      setPhase("host");
      let host: HostInfo | null = null;
      try {
        const hr = await fetch(`/api/speedtest?mode=host&t=${Date.now()}`, {
          cache: "no-store",
        });
        if (hr.ok) {
          const hJson = (await hr.json()) as HostInfo & { ok?: boolean };
          if (hJson.ok) {
            host = {
              online: hJson.online,
              heartbeat_age_seconds: hJson.heartbeat_age_seconds,
              has_stream: hJson.has_stream,
              region: hJson.region,
            };
          }
        }
      } catch {
        host = null;
      }

      const evaluation = evaluateResult(packetLossPct, jitterMs, downloadMbps);

      setResult({
        avgMs,
        jitterMs,
        packetLossPct,
        downloadMbps,
        host,
        ...evaluation,
      });
      setProgressPct(100);
      setPhase("done");
    } catch (e) {
      setErr(
        e instanceof Error
          ? e.message
          : "Could not complete speed & ping test. Check your connection."
      );
      setPhase("error");
    }
  };

  const ratingBadgeClass =
    result?.rating === "Excellent"
      ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
      : result?.rating === "Good"
      ? "border-[#00b8d4]/40 bg-[#00b8d4]/15 text-[#8ee8f5]"
      : result?.rating === "Fair"
      ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
      : "border-rose-400/40 bg-rose-500/15 text-rose-300";

  const phaseLabel =
    phase === "ping"
      ? "Checking ping & jitter..."
      : phase === "download"
      ? `Testing download speed${liveMbps !== null ? ` — ${liveMbps} Mbps` : "..."}`
      : phase === "host"
      ? "Checking console status..."
      : "";

  return (
    <section className="rounded-[20px] border border-[#333333] bg-[#171717] p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[#333333] bg-[#1c1c1c] text-[#8ee8f5]">
            <Gauge className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-[17px] font-medium text-white sm:text-[18px]">
              Speed &amp; ping test
            </h2>
            <p className="mt-0.5 text-[12px] text-[#a3a3a3] sm:text-[13px]">
              Check your download speed, ping, and jitter before booking.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={running}
          onClick={() => void runTest()}
          className="inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-[10px] border border-[#5c5c5c] bg-[#1c1c1c] px-5 text-[13px] font-medium text-white transition hover:border-[#00b8d4] hover:bg-[#00b8d4]/10 disabled:opacity-60 sm:w-auto"
        >
          {running ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-[#8ee8f5]" />
              Testing...
            </>
          ) : result ? (
            <>
              <RefreshCw className="h-4 w-4 text-[#8ee8f5]" />
              Test again
            </>
          ) : (
            <>
              <Wifi className="h-4 w-4 text-[#8ee8f5]" />
              Run speed test
            </>
          )}
        </button>
      </div>

      {running && (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#d1d1d1]">{phaseLabel}</span>
            <span className="tabular font-mono text-[#8ee8f5]">{progressPct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2a2a2a]">
            <div
              className="h-full rounded-full bg-[#00b8d4] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {err && (
        <div className="mt-4 flex items-start gap-2 rounded-[12px] border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{err}</span>
        </div>
      )}

      {result && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3.5">
              <p className="flex items-center gap-1 text-[11px] text-[#a3a3a3]">
                <Download className="h-3 w-3 text-[#8ee8f5]" />
                Download
              </p>
              <p className="tabular mt-1 font-mono text-2xl font-semibold text-white">
                {result.downloadMbps}
                <span className="ml-1 text-[11px] font-normal text-[#a3a3a3]">
                  Mbps
                </span>
              </p>
            </div>

            <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3.5">
              <p className="text-[11px] text-[#a3a3a3]">Ping</p>
              <p className="tabular mt-1 font-mono text-2xl font-semibold text-white">
                {result.avgMs}
                <span className="ml-1 text-[11px] font-normal text-[#a3a3a3]">
                  ms
                </span>
              </p>
            </div>

            <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3.5">
              <p className="text-[11px] text-[#a3a3a3]">Jitter</p>
              <p className="tabular mt-1 font-mono text-2xl font-semibold text-[#8ee8f5]">
                {result.jitterMs}
                <span className="ml-1 text-[11px] font-normal text-[#a3a3a3]">
                  ms
                </span>
              </p>
            </div>

            <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3.5">
              <p className="text-[11px] text-[#a3a3a3]">Loss</p>
              <p
                className={`tabular mt-1 font-mono text-2xl font-semibold ${
                  result.packetLossPct === 0
                    ? "text-emerald-400"
                    : "text-rose-400"
                }`}
              >
                {result.packetLossPct}
                <span className="ml-0.5 text-[11px] font-normal text-[#a3a3a3]">
                  %
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-[12px] border border-[#333333] bg-[#1c1c1c] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${ratingBadgeClass}`}
                >
                  {result.rating}
                </span>
                <span className="text-xs font-medium text-white">
                  Recommended: {result.recommendedPreset}
                </span>
              </div>
              <p className="text-[12px] text-[#a3a3a3]">{result.note}</p>
            </div>

            {result.host && (
              <span
                className={`inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] ${
                  result.host.online
                    ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                    : "border-rose-500/35 bg-rose-500/12 text-rose-300"
                }`}
              >
                <Server className="h-3 w-3" />
                {result.host.online ? "Console Online" : "Console Offline"}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

