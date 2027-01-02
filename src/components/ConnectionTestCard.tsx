"use client";

import { useState } from "react";
import {
  Activity,
  CheckCircle2,
  Download,
  Gauge,
  Globe,
  Loader2,
  RefreshCw,
  Server,
  Wifi,
  AlertTriangle,
} from "lucide-react";

type TestPhase = "idle" | "ping" | "download" | "host" | "done" | "error";

interface NetworkInformationLike {
  effectiveType?: string;
  type?: string;
  downlink?: number;
  rtt?: number;
}

interface HostInfo {
  online: boolean;
  heartbeat_age_seconds: number | null;
  has_stream: boolean;
  region: string;
}

interface SpeedTestResult {
  avgMs: number;
  minMs: number;
  maxMs: number;
  jitterMs: number;
  packetLossPct: number;
  samples: (number | null)[];
  downloadMbps: number;
  bytesDownloaded: number;
  testedAt: string;
  rating: "Excellent" | "Good" | "Fair" | "Poor";
  recommendedPreset: string;
  note: string;
  connectionLabel: string;
  host: HostInfo | null;
}

function getBrowserConnectionLabel(): string {
  if (typeof navigator === "undefined") return "Browser";
  const conn = (navigator as Navigator & { connection?: NetworkInformationLike })
    .connection;
  if (!conn) return "Active Network";
  const type = conn.type && conn.type !== "unknown" ? conn.type.toUpperCase() : "";
  const eff = conn.effectiveType ? conn.effectiveType.toUpperCase() : "";
  if (type && eff && type !== eff) return `${type} (${eff})`;
  return type || eff || "Active Network";
}

function evaluateResult(
  avgMs: number,
  jitterMs: number,
  packetLossPct: number,
  downloadMbps: number
): {
  rating: SpeedTestResult["rating"];
  recommendedPreset: string;
  note: string;
} {
  if (packetLossPct >= 25 || avgMs > 260 || downloadMbps < 4) {
    return {
      rating: "Poor",
      recommendedPreset: "Low Latency (4.5 Mbps)",
      note: "Connection is unstable or slow right now. Move closer to Wi-Fi or switch to 5 GHz / stronger 4G/5G before booking.",
    };
  }
  if (packetLossPct > 0 || avgMs > 150 || jitterMs > 70 || downloadMbps < 10) {
    return {
      rating: "Fair",
      recommendedPreset: "Low Latency 720p · 60 FPS",
      note: "Playable on Low Latency mode. For the smoothest response, avoid background downloads while playing.",
    };
  }
  if (avgMs > 85 || jitterMs > 35 || downloadMbps < 20) {
    return {
      rating: "Good",
      recommendedPreset: "Balanced 720p · 60 FPS",
      note: "Great stability and speed for smooth mobile browser gameplay.",
    };
  }
  return {
    rating: "Excellent",
    recommendedPreset: "HD 1080p · 60 FPS",
    note: "Fast bandwidth with low latency and tight jitter — ready for crisp 60 FPS streaming.",
  };
}

export function ConnectionTestCard() {
  const [phase, setPhase] = useState<TestPhase>("idle");
  const [progressPct, setProgressPct] = useState(0);
  const [livePingSamples, setLivePingSamples] = useState<(number | null)[]>([]);
  const [liveMbps, setLiveMbps] = useState<number | null>(null);
  const [result, setResult] = useState<SpeedTestResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const running = phase === "ping" || phase === "download" || phase === "host";

  const runTest = async () => {
    setPhase("ping");
    setProgressPct(4);
    setLivePingSamples([]);
    setLiveMbps(null);
    setResult(null);
    setErr(null);

    try {
      // Warmup request to establish TLS / keep-alive connection (not counted in ping stats)
      await fetch(`/api/speedtest?mode=ping&w=${Date.now()}`, {
        cache: "no-store",
      }).catch(() => {});

      // Phase 1: 8 real zero-DB HTTP RTT samples (measures real latency, jitter & loss)
      const totalSamples = 8;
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
          const rtt = Math.max(1, Math.round(performance.now() - t0));
          samples.push(rtt);
        } catch {
          samples.push(null);
        } finally {
          window.clearTimeout(timeout);
        }
        setLivePingSamples([...samples]);
        setProgressPct(Math.round(((i + 1) / totalSamples) * 42));
      }

      const validSamples = samples.filter((n): n is number => n !== null);
      if (validSamples.length === 0) {
        throw new Error("All ping packets failed. Check your internet connection.");
      }

      const avgMs = Math.round(
        validSamples.reduce((sum, n) => sum + n, 0) / validSamples.length
      );
      const minMs = Math.min(...validSamples);
      const maxMs = Math.max(...validSamples);

      // Standard RFC-style average consecutive jitter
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

      // Phase 2: Real 2 MB uncompressible download speed test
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
            setProgressPct(42 + Math.min(48, Math.round((receivedBytes / totalExpected) * 48)));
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

      // Phase 3: Check real host console heartbeat readiness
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

      const evaluation = evaluateResult(
        avgMs,
        jitterMs,
        packetLossPct,
        downloadMbps
      );

      setResult({
        avgMs,
        minMs,
        maxMs,
        jitterMs,
        packetLossPct,
        samples,
        downloadMbps,
        bytesDownloaded: receivedBytes,
        testedAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        connectionLabel: getBrowserConnectionLabel(),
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

  const chartSamples = running ? livePingSamples : result?.samples ?? [];
  const validChartMax = Math.max(
    40,
    ...chartSamples.filter((n): n is number => n !== null)
  );

  const phaseLabel =
    phase === "ping"
      ? `Measuring latency & jitter (${livePingSamples.length}/8)...`
      : phase === "download"
      ? `Testing real download speed${liveMbps !== null ? ` — ${liveMbps} Mbps` : "..."}`
      : phase === "host"
      ? "Checking CloudRig console status..."
      : "";

  return (
    <section className="rounded-[20px] border border-[#333333] bg-[#171717] p-4 sm:p-6">
      {/* Header */}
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
              Measures real latency, jitter, packet loss, and download speed from
              your device before you book.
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
              Run again
            </>
          ) : (
            <>
              <Wifi className="h-4 w-4 text-[#8ee8f5]" />
              Run speed &amp; ping test
            </>
          )}
        </button>
      </div>

      {/* Live Progress Bar */}
      {running && (
        <div className="mt-4 space-y-2 rounded-[14px] border border-[#333333] bg-[#1c1c1c] p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#e6e6e6]">{phaseLabel}</span>
            <span className="tabular font-mono text-[#8ee8f5]">{progressPct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#2a2a2a]">
            <div
              className="h-full rounded-full bg-[#00b8d4] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Error State */}
      {err && (
        <div className="mt-4 flex items-start gap-2 rounded-[12px] border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{err}</span>
        </div>
      )}

      {/* Live Mini Ping Chart (during ping phase & in final result) */}
      {chartSamples.length > 0 && (
        <div className="mt-4 rounded-[14px] border border-[#333333] bg-[#1c1c1c] p-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px] text-[#a3a3a3]">
            <span className="flex items-center gap-1.5 font-medium text-[#d1d1d1]">
              <Activity className="h-3.5 w-3.5 text-[#8ee8f5]" />
              Real ping samples (8 packets)
            </span>
            {result && (
              <span className="tabular font-mono">
                {result.minMs}–{result.maxMs} ms
              </span>
            )}
          </div>
          <div className="grid h-12 grid-cols-8 items-end gap-1.5">
            {Array.from({ length: 8 }).map((_, idx) => {
              const val = chartSamples[idx];
              if (val === undefined) {
                return (
                  <div
                    key={idx}
                    className="h-2 rounded-sm bg-[#2a2a2a]"
                  />
                );
              }
              if (val === null) {
                return (
                  <div
                    key={idx}
                    title="Packet lost"
                    className="h-full rounded-sm bg-rose-500/50"
                  />
                );
              }
              const pct = Math.max(18, Math.round((val / validChartMax) * 100));
              const barColor =
                val <= 85
                  ? "bg-[#00b8d4]"
                  : val <= 150
                  ? "bg-amber-400"
                  : "bg-rose-400";
              return (
                <div
                  key={idx}
                  title={`Packet ${idx + 1}: ${val} ms`}
                  className="flex h-full flex-col items-center justify-end gap-1"
                >
                  <div
                    className={`w-full rounded-sm transition-all duration-300 ${barColor}`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
              );
            })}
          </div>
          {result && (
            <div className="mt-1.5 grid grid-cols-8 gap-1.5 text-center font-mono text-[9px] text-[#a3a3a3] sm:text-[10px]">
              {result.samples.map((s, idx) => (
                <span key={idx} className={s === null ? "text-rose-400" : ""}>
                  {s === null ? "×" : s}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Real Final Metrics Grid */}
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
              <p className="text-[11px] text-[#a3a3a3]">Avg Ping</p>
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
              <p className="text-[11px] text-[#a3a3a3]">Packet Loss</p>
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

          {/* Recommendation + Real Host / Network Readout */}
          <div className="flex flex-col gap-3 rounded-[14px] border border-[#333333] bg-[#1c1c1c] p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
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
              <p className="text-[12px] leading-relaxed text-[#d1d1d1]">
                {result.note}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] sm:shrink-0 sm:flex-col sm:items-end sm:gap-1">
              {result.host && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 ${
                    result.host.online
                      ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                      : "border-rose-500/35 bg-rose-500/12 text-rose-300"
                  }`}
                >
                  <Server className="h-3 w-3" />
                  {result.host.online ? "Console Online" : "Console Offline"}
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-[#a3a3a3]">
                <Globe className="h-3 w-3" />
                {result.connectionLabel}
                {result.host?.region ? ` · ${result.host.region}` : ""}
              </span>
              <span className="inline-flex items-center gap-1 text-[#737373]">
                <CheckCircle2 className="h-3 w-3" />
                {(result.bytesDownloaded / (1024 * 1024)).toFixed(1)} MB ·{" "}
                {result.testedAt}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
