"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Gamepad2,
  Loader2,
  LogOut,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Timer,
  WifiOff,
  XCircle,
} from "lucide-react";
import {
  formatCountdownMMSS,
  formatDurationLabel,
  formatNpr,
} from "@/lib/format";
import type { PublicSessionResponse } from "@/lib/types";
import type { StreamProbeResult } from "@/lib/stream-probe";

interface SessionPlayerClientProps {
  token: string;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

type StreamState = "idle" | "checking" | "ready" | "error";

export function SessionPlayerClient({ token }: SessionPlayerClientProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const sessionRef = useRef<PublicSessionResponse | null>(null);

  const [session, setSession] = useState<PublicSessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);

  // Stream health & iframe lifecycle (prevents blank white screen!)
  const [streamState, setStreamState] = useState<StreamState>("idle");
  const [streamError, setStreamError] = useState<string | null>(null);
  const [frameBlocked, setFrameBlocked] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeTimedOut, setIframeTimedOut] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);

  // HUD state for active stream
  const [hudExpanded, setHudExpanded] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenNote, setFullscreenNote] = useState<string | null>(null);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const fetchSession = useCallback(async () => {
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });

      if (res.status === 404 || res.status === 400) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || "Booking session not found.");
        setSession(null);
        setLoading(false);
        return;
      }

      if (!res.ok) {
        throw new Error("Connection hiccup while checking session status.");
      }

      const data = (await res.json()) as PublicSessionResponse;
      setError(null);

      // Compute fresh remaining seconds from server clock difference
      const serverNow = Date.parse(data.server_time);
      const clientNow = Date.now();
      const clockSkewMs = Number.isNaN(serverNow) ? 0 : serverNow - clientNow;

      let computedRemaining = data.remaining_seconds;
      if (data.status === "active" && data.end_time) {
        const endMs = Date.parse(data.end_time);
        if (!Number.isNaN(endMs)) {
          computedRemaining = Math.max(
            0,
            Math.ceil((endMs - (clientNow + clockSkewMs)) / 1000)
          );
        }
      }

      const safeData: PublicSessionResponse =
        data.status === "active" && computedRemaining > 0
          ? data
          : {
              ...data,
              status:
                data.status === "active" && computedRemaining <= 0
                  ? "completed"
                  : data.status,
              remaining_seconds: 0,
              stream_url: null,
            };

      setSession(safeData);
      setRemainingSeconds(computedRemaining);
    } catch {
      setError((prev) =>
        sessionRef.current ? prev : "Unable to reach server. Retrying..."
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  const checkStreamHealth = useCallback(async () => {
    setStreamState("checking");
    setStreamError(null);
    setFrameBlocked(false);
    setIframeLoaded(false);
    setIframeTimedOut(false);

    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(token)}/stream-check`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        setStreamState("error");
        setStreamError("Could not reach the stream server health check.");
        return;
      }
      const probe = (await res.json()) as StreamProbeResult;
      if (!probe.reachable || probe.frame_blocked) {
        setStreamState("error");
        setFrameBlocked(probe.frame_blocked);
        setStreamError(
          probe.reason ||
            "The host PC's stream server is unreachable right now."
        );
        return;
      }
      setIframeKey((k) => k + 1);
      setStreamState("ready");
    } catch {
      setStreamState("error");
      setStreamError(
        "Unable to verify stream availability. Check your connection and retry."
      );
    }
  }, [token]);

  // Initial fetch
  useEffect(() => {
    void fetchSession();
  }, [fetchSession]);

  // Poll every 3 seconds while pending or active
  useEffect(() => {
    if (!session) return;
    if (session.status !== "pending" && session.status !== "active") return;

    const pollId = window.setInterval(() => {
      void fetchSession();
    }, 3000);

    return () => window.clearInterval(pollId);
  }, [session?.status, fetchSession]);

  // Local 1-second countdown tick when active
  useEffect(() => {
    if (session?.status !== "active") return;

    const tickId = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setSession((current) =>
            current
              ? {
                  ...current,
                  status: "completed",
                  remaining_seconds: 0,
                  stream_url: null,
                }
              : current
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(tickId);
  }, [session?.status]);

  // Trigger stream reachability probe whenever entering active stream URL
  const activeStreamUrl =
    session?.status === "active" && remainingSeconds > 0
      ? session.stream_url
      : null;

  useEffect(() => {
    if (activeStreamUrl) {
      void checkStreamHealth();
    } else {
      setStreamState("idle");
      setStreamError(null);
      setIframeLoaded(false);
      setIframeTimedOut(false);
    }
  }, [activeStreamUrl, checkStreamHealth]);

  // Timeout guard in case iframe stays blank even after probe succeeded
  useEffect(() => {
    if (streamState !== "ready" || iframeLoaded) return;
    const t = window.setTimeout(() => {
      setIframeTimedOut(true);
    }, 14000);
    return () => window.clearTimeout(t);
  }, [streamState, iframeLoaded, iframeKey]);

  // Auto-collapse HUD after 6 seconds on active stream
  useEffect(() => {
    if (streamState !== "ready" || !iframeLoaded) return;
    const timer = window.setTimeout(() => setHudExpanded(false), 6000);
    return () => window.clearTimeout(timer);
  }, [streamState, iframeLoaded]);

  // Keep screen awake during active gameplay
  const isPlaying =
    session?.status === "active" &&
    remainingSeconds > 0 &&
    Boolean(session.stream_url);

  useEffect(() => {
    async function requestWakeLock() {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
        };
        if (nav.wakeLock && !wakeLockRef.current) {
          wakeLockRef.current = await nav.wakeLock.request("screen");
        }
      } catch {
        // Wake lock is best-effort
      }
    }

    if (isPlaying) {
      void requestWakeLock();
    } else if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }

    return () => {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [isPlaying]);

  // Track browser fullscreen state
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  const toggleFullscreen = async () => {
    setFullscreenNote(null);
    const el = containerRef.current;
    if (!el) return;

    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (typeof el.requestFullscreen === "function") {
        await el.requestFullscreen();
        try {
          const orientation = screen.orientation as ScreenOrientation & {
            lock?: (mode: string) => Promise<void>;
          };
          if (orientation?.lock) {
            await orientation.lock("landscape");
          }
        } catch {
          // Optional
        }
      } else {
        setFullscreenNote(
          "On iPhone Safari, tap Share → Add to Home Screen for full screen."
        );
      }
    } catch {
      setFullscreenNote(
        "Rotate your phone sideways for the biggest fullscreen view."
      );
    }
  };

  const handleCopySessionLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  // Loading state
  if (loading) {
    return (
      <div className="gaming-grid-bg flex min-h-[100dvh] flex-col items-center justify-center px-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-500/10 text-emerald-300 shadow-[0_0_40px_-10px_rgba(16,185,129,0.5)]">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
        <h1 className="mt-5 font-display text-xl font-bold text-white">
          Loading Your Session...
        </h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Connecting securely to CloudRig
        </p>
      </div>
    );
  }

  // Error / Not Found state
  if (!session) {
    return (
      <div className="gaming-grid-bg flex min-h-[100dvh] flex-col items-center justify-center px-6 text-center">
        <div className="glass-card w-full max-w-md rounded-3xl p-7">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-500/15 text-rose-400">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-white">
            Session Not Found
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            {error || "This booking link is invalid or has expired."}
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void fetchSession();
              }}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 text-sm font-medium text-white transition hover:bg-white/10"
            >
              <RefreshCw className="h-4 w-4" />
              Retry
            </button>
            <Link
              href="/"
              className="btn-primary-gradient inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold transition"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Booking
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // PENDING: Waiting for Admin Approval
  if (session.status === "pending") {
    return (
      <div className="gaming-grid-bg flex min-h-[100dvh] flex-col items-center justify-center px-4 py-10">
        <div className="glass-card w-full max-w-md rounded-3xl p-6 text-center sm:p-8">
          {/* Progress Stepper */}
          <div className="mb-6 flex items-center justify-center gap-2 text-[11px] font-medium">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              Booked
            </span>
            <span className="h-px w-4 bg-white/15" />
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-amber-200">
              <Loader2 className="h-3 w-3 animate-spin" />
              Verifying
            </span>
            <span className="h-px w-4 bg-white/15" />
            <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-slate-400">
              Play
            </span>
          </div>

          {/* Animated radar pulse */}
          <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
            <span className="animate-pulse-ring absolute inset-0 rounded-full border-2 border-cyan-400/45" />
            <span className="animate-pulse-ring absolute inset-2 rounded-full border-2 border-emerald-400/40 [animation-delay:0.65s]" />
            <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500/25 to-cyan-500/25 text-emerald-200 ring-1 ring-emerald-400/45 shadow-[0_0_30px_-5px_rgba(16,185,129,0.5)]">
              <ShieldCheck className="h-8 w-8" />
            </div>
          </div>

          <h1 className="mt-5 font-display text-2xl font-bold text-white sm:text-3xl">
            Waiting for Approval
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Keep this page open — your stream launches automatically the moment
            your payment is verified. Checking every 3 seconds.
          </p>

          {/* Booking Details Summary */}
          <div className="mt-6 space-y-2.5 rounded-2xl border border-white/10 bg-black/40 p-4 text-left text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Player</span>
              <span className="font-semibold text-white">
                {session.player_name}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Time Pack</span>
              <span className="font-medium text-emerald-300">
                {session.package_name ??
                  formatDurationLabel(session.duration_minutes)}{" "}
                ({formatDurationLabel(session.duration_minutes)})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Amount</span>
              <span className="font-display font-bold text-white">
                {formatNpr(session.amount_npr)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Txn ID</span>
              <span className="max-w-[60%] truncate font-mono text-xs text-cyan-300">
                {session.transaction_id}
              </span>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-cyan-500/20 bg-cyan-500/5 px-3 py-2.5 text-xs text-cyan-200">
            <RotateCw className="h-3.5 w-3.5 shrink-0" />
            <span>Tip: Unlock auto-rotate so you can play in landscape!</span>
          </div>

          <div className="mt-5 flex items-center justify-between gap-2 border-t border-white/10 pt-4 text-xs">
            <button
              type="button"
              onClick={() => void handleCopySessionLink()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Link Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Save Link
                </>
              )}
            </button>
            <Link
              href="/"
              className="font-medium text-slate-400 transition hover:text-white"
            >
              ← Back Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // REJECTED state
  if (session.status === "rejected") {
    return (
      <div className="gaming-grid-bg flex min-h-[100dvh] flex-col items-center justify-center px-4 py-10">
        <div className="glass-card w-full max-w-md rounded-3xl border-rose-500/30 p-7 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-500/15 text-rose-400">
            <XCircle className="h-8 w-8" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-white">
            Booking Rejected
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Admin could not verify payment for transaction{" "}
            <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-xs text-rose-300">
              {session.transaction_id}
            </code>
            . If you already paid, contact the host with your receipt or submit
            a fresh booking.
          </p>
          <Link
            href="/"
            className="btn-primary-gradient mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-display text-sm font-bold transition"
          >
            <Gamepad2 className="h-4 w-4" />
            Book Again
          </Link>
        </div>
      </div>
    );
  }

  // ACTIVE & STILL HAS TIME & STREAM URL IS AUTHORIZED
  if (isPlaying && session.stream_url) {
    const isWarning = remainingSeconds <= 300;
    const isCritical = remainingSeconds <= 60;
    const showErrorOverlay = streamState === "error" || iframeTimedOut;
    const showConnectingOverlay =
      !showErrorOverlay && (streamState === "checking" || !iframeLoaded);

    return (
      <div
        ref={containerRef}
        className="relative h-[100dvh] w-screen overflow-hidden bg-[#05070c] select-none"
      >
        {/* Protected Full-Screen Game Stream Iframe — only mounted when reachable & not blocked */}
        {streamState === "ready" && !frameBlocked && (
          <iframe
            key={`${session.session_token}-${iframeKey}`}
            src={session.stream_url}
            title="CloudRig Live Game Stream"
            allow="autoplay; fullscreen; gamepad; clipboard-read; clipboard-write"
            allowFullScreen
            onLoad={() => {
              setIframeLoaded(true);
              setIframeTimedOut(false);
            }}
            onError={() => {
              setStreamState("error");
              setStreamError("The stream frame failed to load.");
            }}
            className={`h-full w-full border-0 bg-[#05070c] transition-opacity duration-300 ${
              iframeLoaded && !showErrorOverlay ? "opacity-100" : "opacity-0"
            }`}
          />
        )}

        {/* Dark Connecting Overlay (replaces blank white screen while loading) */}
        {showConnectingOverlay && (
          <div className="gaming-grid-bg absolute inset-0 z-20 flex flex-col items-center justify-center px-6 text-center">
            <div className="glass-card w-full max-w-sm rounded-3xl p-7">
              <div className="relative mx-auto flex h-20 w-20 items-center justify-center">
                <span className="animate-pulse-ring absolute inset-0 rounded-full border-2 border-emerald-400/45" />
                <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-400 text-slate-950 shadow-lg shadow-emerald-500/30">
                  <Gamepad2 className="h-7 w-7" />
                </div>
              </div>
              <h2 className="mt-5 font-display text-xl font-bold text-white">
                Connecting to Game PC...
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Starting your live stream session. This usually takes a few
                seconds — please stay on this screen.
              </p>
              <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-1.5 font-mono text-xs font-semibold text-emerald-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {formatCountdownMMSS(remainingSeconds)} remaining
              </div>
            </div>
          </div>
        )}

        {/* Stream Offline / Blocked / Timeout Fallback (NO MORE WHITE SCREEN!) */}
        {showErrorOverlay && (
          <div className="gaming-grid-bg absolute inset-0 z-30 flex flex-col items-center justify-center px-4 py-10 text-center">
            <div className="glass-card w-full max-w-md rounded-3xl border-amber-400/30 p-7">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/15 text-amber-300">
                <WifiOff className="h-8 w-8" />
              </div>

              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 font-mono text-xs font-semibold text-emerald-300">
                <Timer className="h-3.5 w-3.5" />
                Session Active • {formatCountdownMMSS(remainingSeconds)} left
              </div>

              <h2 className="mt-4 font-display text-2xl font-bold text-white">
                {frameBlocked
                  ? "Browser Blocked Embedded Stream"
                  : iframeTimedOut
                  ? "Stream Took Too Long to Load"
                  : "Stream Server Unreachable"}
              </h2>

              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                {streamError ||
                  "The host PC's streaming tunnel appears offline or expired right now. Ask the admin to start the stream host and update the tunnel URL."}
              </p>

              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => void checkStreamHealth()}
                  className="btn-primary-gradient inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition"
                >
                  <RefreshCw className="h-4 w-4" />
                  Retry Connection
                </button>
                <a
                  href={session.stream_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-semibold text-white transition hover:bg-white/10"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open Directly
                </a>
              </div>

              <p className="mt-4 text-[11px] text-slate-500">
                Your session link stays active until your timer ends. Refresh
                anytime once the host is online.
              </p>
            </div>
          </div>
        )}

        {/* Compact Collapsible Floating HUD Pill */}
        <div className="pointer-events-none fixed left-1/2 top-[max(0.5rem,env(safe-area-inset-top))] z-40 flex -translate-x-1/2 flex-col items-center">
          <div className="pointer-events-auto flex flex-col items-center rounded-2xl border border-white/15 bg-[#070a12]/85 shadow-2xl shadow-black/80 backdrop-blur-xl transition-all">
            <button
              type="button"
              onClick={() => setHudExpanded((v) => !v)}
              className="flex items-center gap-2.5 px-3.5 py-1.5 text-xs font-semibold text-white"
              aria-expanded={hudExpanded}
              aria-label="Toggle session HUD"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isCritical
                    ? "animate-ping bg-rose-500"
                    : isWarning
                    ? "bg-amber-400"
                    : "bg-emerald-400"
                }`}
              />
              <Timer
                className={`h-3.5 w-3.5 ${
                  isCritical
                    ? "text-rose-400"
                    : isWarning
                    ? "text-amber-300"
                    : "text-emerald-400"
                }`}
              />
              <span
                className={`font-mono text-sm font-bold tabular-nums ${
                  isCritical
                    ? "text-rose-400"
                    : isWarning
                    ? "text-amber-300"
                    : "text-white"
                }`}
              >
                {formatCountdownMMSS(remainingSeconds)}
              </span>
              {hudExpanded ? (
                <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              )}
            </button>

            {hudExpanded && (
              <div className="flex flex-col items-center gap-2 border-t border-white/10 px-3 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] text-cyan-200">
                  <RotateCw className="h-3 w-3 shrink-0" />
                  <span>Rotate Phone for Best View</span>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                  >
                    {isFullscreen ? (
                      <>
                        <Minimize2 className="h-3.5 w-3.5" />
                        Exit
                      </>
                    ) : (
                      <>
                        <Maximize2 className="h-3.5 w-3.5" />
                        Fullscreen
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void checkStreamHealth()}
                    className="inline-flex items-center gap-1 rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-medium text-cyan-200 transition hover:bg-cyan-500/20"
                    title="Reload stream"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Reload
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmExitOpen(true)}
                    className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-rose-500/40 hover:text-rose-200"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Leave
                  </button>
                </div>

                {fullscreenNote && (
                  <p className="max-w-[240px] text-center text-[10px] leading-snug text-amber-200">
                    {fullscreenNote}
                  </p>
                )}

                {isCritical && (
                  <p className="text-[10px] font-semibold text-rose-300">
                    Less than 1 minute remaining!
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Exit Confirmation Modal */}
        {confirmExitOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
            <div className="glass-card w-full max-w-xs rounded-2xl p-5 text-center">
              <h2 className="font-display text-lg font-bold text-white">
                Leave Stream View?
              </h2>
              <p className="mt-1.5 text-xs text-slate-400">
                Your session timer will keep running until{" "}
                {formatCountdownMMSS(remainingSeconds)} runs out. You can reopen
                this link anytime before it expires.
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmExitOpen(false)}
                  className="h-10 flex-1 rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-white hover:bg-white/10"
                >
                  Keep Playing
                </button>
                <Link
                  href="/"
                  className="flex h-10 flex-1 items-center justify-center rounded-xl bg-rose-500 text-xs font-bold text-white hover:bg-rose-400"
                >
                  Go Home
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Active status but admin hasn't configured stream_url yet
  if (
    session.status === "active" &&
    remainingSeconds > 0 &&
    !session.stream_url
  ) {
    return (
      <div className="gaming-grid-bg flex min-h-[100dvh] flex-col items-center justify-center px-4 py-10">
        <div className="glass-card w-full max-w-md rounded-3xl border-amber-500/30 p-7 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/15 text-amber-300">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-white">
            Stream URL Not Configured
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Your session is active ({formatCountdownMMSS(remainingSeconds)}{" "}
            left), but the host has not set a streaming URL yet. Please notify
            the admin.
          </p>
          <button
            type="button"
            onClick={() => void fetchSession()}
            className="btn-primary-gradient mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold transition"
          >
            <RefreshCw className="h-4 w-4" />
            Check Again
          </button>
        </div>
      </div>
    );
  }

  // COMPLETED / FORCE_STOPPED / TIME EXPIRED (iframe completely unmounted)
  return (
    <div className="gaming-grid-bg flex min-h-[100dvh] flex-col items-center justify-center px-4 py-10">
      <div className="glass-card w-full max-w-md rounded-3xl p-7 text-center sm:p-8">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-slate-800/80 text-emerald-400 shadow-inner">
          <Clock className="h-8 w-8" />
        </div>

        <h1 className="mt-5 font-display text-2xl font-bold text-white sm:text-3xl">
          Session Ended
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          {session.status === "force_stopped"
            ? "Your session was stopped by the admin. Reach out if you have any questions."
            : "Your game time is up and the stream has been securely disconnected. Thanks for playing!"}
        </p>

        <div className="mt-6 space-y-2.5 rounded-2xl border border-white/10 bg-black/40 p-4 text-left text-sm">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Player</span>
            <span className="font-semibold text-white">
              {session.player_name}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Time Played</span>
            <span className="font-medium text-slate-200">
              {formatDurationLabel(session.duration_minutes)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Amount</span>
            <span className="font-display font-bold text-emerald-300">
              {formatNpr(session.amount_npr)}
            </span>
          </div>
        </div>

        <Link
          href="/"
          className="btn-primary-gradient mt-6 inline-flex h-13 w-full items-center justify-center gap-2 rounded-2xl font-display text-base font-bold transition"
        >
          <Gamepad2 className="h-5 w-5" />
          Book Another Session
        </Link>
      </div>
    </div>
  );
}
