"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Gamepad2,
  Loader2,
  LogOut,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Timer,
  Vibrate,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import {
  formatCountdown,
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
type ControllerMode = "auto" | "touch" | "physical" | "kbm";
type ControllerStyle = "moonlight" | "dualsense";
type ButtonMapping = "standard" | "swap_xo" | "swap_triggers" | "swap_sticks";
type QualityPreset = "low_latency" | "balanced" | "hd";
type VideoRendererMode = "auto" | "video" | "canvas";
type TransportMode = "websocket" | "auto" | "webrtc";
type VideoFitMode = "fit" | "fill" | "stretch";
type StreamFps = 60 | 120;
type StreamCodec = "h264" | "h265";

interface ControllerSettings {
  mode: ControllerMode;
  style: ControllerStyle;
  scale: number;
  opacity: number;
  sensitivity: number;
  deadzone: number;
  vibration: boolean;
  mapping: ButtonMapping;
}

const DEFAULT_CTRL_SETTINGS: ControllerSettings = {
  mode: "auto",
  style: "moonlight",
  scale: 1.0,
  opacity: 0.65,
  sensitivity: 1.0,
  deadzone: 0.08,
  vibration: true,
  mapping: "standard",
};

const CTRL_STORAGE_KEY = "cr_controller_settings_v3";
const QUALITY_STORAGE_KEY = "cr_stream_quality_v3";
const RENDERER_STORAGE_KEY = "cr_video_renderer_v2";
const TRANSPORT_STORAGE_KEY = "cr_transport_mode_v4";
const FIT_STORAGE_KEY = "cr_video_fit_v1";
const FPS_STORAGE_KEY = "cr_stream_fps_v1";
const CODEC_STORAGE_KEY = "cr_stream_codec_v1";

function loadSavedFps(): StreamFps {
  if (typeof window === "undefined") return 60;
  try {
    const raw = window.localStorage.getItem(FPS_STORAGE_KEY);
    if (raw === "120") return 120;
  } catch {
    // ignore
  }
  return 60;
}

function loadSavedCodec(): StreamCodec {
  if (typeof window === "undefined") return "h264";
  try {
    const raw = window.localStorage.getItem(CODEC_STORAGE_KEY);
    if (raw === "h265") return "h265";
  } catch {
    // ignore
  }
  return "h264";
}

function loadSavedFit(): VideoFitMode {
  if (typeof window === "undefined") return "fit";
  try {
    const raw = window.localStorage.getItem(FIT_STORAGE_KEY);
    if (raw === "fit" || raw === "fill" || raw === "stretch") return raw;
  } catch {
    // ignore
  }
  return "fit";
}

function isIOSDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function hasMediaSource(): boolean {
  if (typeof window === "undefined") return true;
  return typeof (window as Window & { MediaSource?: unknown }).MediaSource === "function";
}

function loadSavedTransport(): TransportMode {
  if (typeof window === "undefined") return "websocket";
  try {
    const raw = window.localStorage.getItem(TRANSPORT_STORAGE_KEY);
    if (raw === "websocket" || raw === "auto" || raw === "webrtc") return raw;
  } catch {
    // ignore
  }
  // Apple WebKit (iPhone Safari / Chrome / Nexus+) lacks MediaSource -> WebRTC + <video>.
  // Desktop & Android default to "websocket" for instant ~1s connect over every network
  // (Wi-Fi, 4G/5G, Cloudflare Tunnel) without stalling on WebRTC ICE candidates.
  return isIOSDevice() || !hasMediaSource() ? "webrtc" : "websocket";
}

function loadSavedRenderer(): VideoRendererMode {
  if (typeof window === "undefined") return "auto";
  try {
    const raw = window.localStorage.getItem(RENDERER_STORAGE_KEY);
    if (raw === "auto" || raw === "video" || raw === "canvas") return raw;
  } catch {
    // ignore storage errors
  }
  return isIOSDevice() || !hasMediaSource() ? "video" : "auto";
}

function loadSavedControllerSettings(): ControllerSettings {
  if (typeof window === "undefined") return DEFAULT_CTRL_SETTINGS;
  try {
    const raw = window.localStorage.getItem(CTRL_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_CTRL_SETTINGS, ...(JSON.parse(raw) as Partial<ControllerSettings>) };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_CTRL_SETTINGS;
}

function loadSavedQuality(): QualityPreset {
  if (typeof window === "undefined") return "balanced";
  try {
    const raw = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    if (raw === "low_latency" || raw === "balanced" || raw === "hd") return raw;
  } catch {
    // ignore storage errors
  }
  return "balanced";
}

export function SessionPlayerClient({ token }: SessionPlayerClientProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const sessionRef = useRef<PublicSessionResponse | null>(null);
  const elapsedStartedRef = useRef(false);

  const [session, setSession] = useState<PublicSessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);

  // Elapsed gameplay timer (auto-starts when live stream connects, NEVER resets on overlay toggle)
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  // Stream health & iframe lifecycle
  const [streamState, setStreamState] = useState<StreamState>("idle");
  const [streamError, setStreamError] = useState<string | null>(null);
  const [frameBlocked, setFrameBlocked] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeTimedOut, setIframeTimedOut] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [pingMs, setPingMs] = useState<number | null>(null);

  // Single floating arrow & slide-over overlay state
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [peekTimerVisible, setPeekTimerVisible] = useState(false);
  const peekTimerRef = useRef<number | null>(null);
  const prevOverlayOpenRef = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenNote, setFullscreenNote] = useState<string | null>(null);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Mobile portrait / landscape detection
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [isIOSClient, setIsIOSClient] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [allowPortraitOverride, setAllowPortraitOverride] = useState(false);

  // PS5 Controller settings synced live to iframe via postMessage
  const [ctrlSettings, setCtrlSettings] = useState<ControllerSettings>(DEFAULT_CTRL_SETTINGS);
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>("balanced");
  const [rendererMode, setRendererMode] = useState<VideoRendererMode>("auto");
  const [transportMode, setTransportMode] = useState<TransportMode>("websocket");
  const [videoFit, setVideoFit] = useState<VideoFitMode>("fit");
  const [streamFps, setStreamFps] = useState<StreamFps>(60);
  const [streamCodec, setStreamCodec] = useState<StreamCodec>("h264");
  const [physicalPadConnected, setPhysicalPadConnected] = useState(false);
  const [physicalPadName, setPhysicalPadName] = useState<string | null>(null);
  const [virtualPadActive, setVirtualPadActive] = useState(false);
  const [activeTab, setActiveTab] = useState<"controller" | "stream">("controller");

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    setCtrlSettings(loadSavedControllerSettings());
    setQualityPreset(loadSavedQuality());
    setRendererMode(loadSavedRenderer());
    setTransportMode(loadSavedTransport());
    setVideoFit(loadSavedFit());
    setStreamFps(loadSavedFps());
    setStreamCodec(loadSavedCodec());
    const touch =
      "ontouchstart" in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia("(pointer: coarse)").matches;
    setIsTouchDevice(touch);
    setIsIOSClient(isIOSDevice() || !hasMediaSource());
  }, []);

  // Show compact timer pill for exactly 5 seconds, then smoothly tuck it inside the arrow menu
  const flashTimerFor5s = useCallback(() => {
    if (peekTimerRef.current) {
      window.clearTimeout(peekTimerRef.current);
    }
    setPeekTimerVisible(true);
    peekTimerRef.current = window.setTimeout(() => {
      setPeekTimerVisible(false);
      peekTimerRef.current = null;
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (peekTimerRef.current) {
        window.clearTimeout(peekTimerRef.current);
      }
    };
  }, []);

  // Track orientation dynamically
  useEffect(() => {
    const updateOrientation = () => {
      const portrait = window.matchMedia("(orientation: portrait)").matches;
      setIsPortrait(portrait);
    };
    updateOrientation();
    window.addEventListener("resize", updateOrientation);
    window.addEventListener("orientationchange", updateOrientation);
    return () => {
      window.removeEventListener("resize", updateOrientation);
      window.removeEventListener("orientationchange", updateOrientation);
    };
  }, []);

  // Post message helper to embedded moonlight-web PS5 touch controller
  const postToStream = useCallback((payload: Record<string, unknown>) => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) win.postMessage(payload, "*");
    } catch {
      // ignore cross-origin transient failures
    }
  }, []);

  // Receive telemetry from embedded touch-controller.js
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const d = event.data as
        | {
            type?: string;
            virtualActive?: boolean;
            physicalConnected?: boolean;
            physicalGamepadName?: string | null;
          }
        | undefined;
      if (!d || typeof d !== "object") return;
      if (d.type === "cloudrig:status") {
        setVirtualPadActive(Boolean(d.virtualActive));
        setPhysicalPadConnected(Boolean(d.physicalConnected));
        setPhysicalPadName(d.physicalGamepadName ?? null);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Also watch physical controllers on parent window for instant status updates
  useEffect(() => {
    const scan = () => {
      try {
        const pads = navigator.getGamepads?.() ?? [];
        const real = Array.from(pads).find(
          (g) => g && g.connected && !g.id.includes("CloudRig")
        );
        setPhysicalPadConnected(Boolean(real));
        setPhysicalPadName(real?.id ?? null);
      } catch {
        // ignore
      }
    };
    scan();
    window.addEventListener("gamepadconnected", scan);
    window.addEventListener("gamepaddisconnected", scan);
    return () => {
      window.removeEventListener("gamepadconnected", scan);
      window.removeEventListener("gamepaddisconnected", scan);
    };
  }, []);

  const updateCtrlSettings = useCallback(
    (patch: Partial<ControllerSettings>) => {
      setCtrlSettings((prev) => {
        const next = { ...prev, ...patch };
        try {
          window.localStorage.setItem(CTRL_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        postToStream({ type: "cloudrig:settings", settings: next });
        return next;
      });
    },
    [postToStream]
  );

  const applyQualityPreset = useCallback(
    (preset: QualityPreset) => {
      setQualityPreset(preset);
      try {
        window.localStorage.setItem(QUALITY_STORAGE_KEY, preset);
      } catch {
        // ignore
      }
      postToStream({ type: "cloudrig:quality", preset });
    },
    [postToStream]
  );

  const applyRendererMode = useCallback(
    (renderer: VideoRendererMode) => {
      setRendererMode(renderer);
      try {
        window.localStorage.setItem(RENDERER_STORAGE_KEY, renderer);
      } catch {
        // ignore
      }
      postToStream({ type: "cloudrig:quality", renderer });
    },
    [postToStream]
  );

  const applyTransportMode = useCallback(
    (transport: TransportMode) => {
      setTransportMode(transport);
      try {
        window.localStorage.setItem(TRANSPORT_STORAGE_KEY, transport);
      } catch {
        // ignore
      }
      postToStream({ type: "cloudrig:quality", transport });
    },
    [postToStream]
  );

  const applyVideoFit = useCallback(
    (mode: VideoFitMode) => {
      setVideoFit(mode);
      try {
        window.localStorage.setItem(FIT_STORAGE_KEY, mode);
      } catch {
        // ignore
      }
      postToStream({ type: "cloudrig:fit", mode });
    },
    [postToStream]
  );

  const applyStreamFps = useCallback(
    (fps: StreamFps) => {
      setStreamFps(fps);
      try {
        window.localStorage.setItem(FPS_STORAGE_KEY, String(fps));
      } catch {
        // ignore
      }
      postToStream({ type: "cloudrig:quality", fps });
    },
    [postToStream]
  );

  const applyStreamCodec = useCallback(
    (codec: StreamCodec) => {
      setStreamCodec(codec);
      try {
        window.localStorage.setItem(CODEC_STORAGE_KEY, codec);
      } catch {
        // ignore
      }
      postToStream({ type: "cloudrig:quality", codec });
    },
    [postToStream]
  );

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

  const measurePing = useCallback(async () => {
    try {
      const t0 = performance.now();
      const res = await fetch(`/api/status?p=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        setPingMs(Math.round(performance.now() - t0));
      }
    } catch {
      setPingMs(null);
    }
  }, []);

  const checkStreamHealth = useCallback(async () => {
    postToStream({ type: "cloudrig:reset" });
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
          probe.reason || "The host console stream is unreachable right now."
        );
        return;
      }
      setIframeKey((k) => k + 1);
      setStreamState("ready");
      void measurePing();
    } catch {
      setStreamState("error");
      setStreamError(
        "Unable to verify stream availability. Check your connection and retry."
      );
    }
  }, [token, postToStream, measurePing]);

  useEffect(() => {
    void fetchSession();
  }, [fetchSession]);

  // Poll every 3 seconds while pending or active
  useEffect(() => {
    if (!session) return;
    if (session.status !== "pending" && session.status !== "active") return;
    const pollId = window.setInterval(() => void fetchSession(), 3000);
    return () => window.clearInterval(pollId);
  }, [session?.status, fetchSession]);

  // Local 1-second remaining countdown tick
  useEffect(() => {
    if (session?.status !== "active") return;
    const tickId = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          postToStream({ type: "cloudrig:reset" });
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
  }, [session?.status, postToStream]);

  // Trigger stream probe whenever entering active stream URL
  const activeStreamUrl =
    session?.status === "active" && remainingSeconds > 0
      ? session.stream_url
      : null;

  const effectiveStreamUrl = (() => {
    if (!activeStreamUrl) return null;
    try {
      const u = new URL(activeStreamUrl);
      if (u.pathname.includes("stream.html")) {
        u.searchParams.set("dataTransport", transportMode);
        u.searchParams.set("quality", qualityPreset);
        u.searchParams.set("renderer", rendererMode);
        u.searchParams.set("fit", videoFit);
        u.searchParams.set("fps", String(streamFps));
        u.searchParams.set("codec", streamCodec);
      }
      return u.toString();
    } catch {
      return activeStreamUrl;
    }
  })();

  useEffect(() => {
    if (activeStreamUrl) {
      void checkStreamHealth();
    } else {
      postToStream({ type: "cloudrig:reset" });
      setStreamState("idle");
      setStreamError(null);
      setIframeLoaded(false);
      setIframeTimedOut(false);
      elapsedStartedRef.current = false;
    }
  }, [activeStreamUrl, checkStreamHealth, postToStream]);

  // Timeout guard if iframe stays blank
  useEffect(() => {
    if (streamState !== "ready" || iframeLoaded) return;
    const t = window.setTimeout(() => setIframeTimedOut(true), 15000);
    return () => window.clearTimeout(t);
  }, [streamState, iframeLoaded, iframeKey]);

  // Push initial settings & request status once iframe loads (not on every slider drag)
  const ctrlSettingsRef = useRef(ctrlSettings);
  const qualityPresetRef = useRef(qualityPreset);
  const rendererModeRef = useRef(rendererMode);
  const transportModeRef = useRef(transportMode);
  const videoFitRef = useRef(videoFit);
  const streamFpsRef = useRef(streamFps);
  const streamCodecRef = useRef(streamCodec);
  useEffect(() => {
    videoFitRef.current = videoFit;
  }, [videoFit]);
  useEffect(() => {
    streamFpsRef.current = streamFps;
  }, [streamFps]);
  useEffect(() => {
    streamCodecRef.current = streamCodec;
  }, [streamCodec]);
  useEffect(() => {
    ctrlSettingsRef.current = ctrlSettings;
  }, [ctrlSettings]);
  useEffect(() => {
    qualityPresetRef.current = qualityPreset;
  }, [qualityPreset]);
  useEffect(() => {
    rendererModeRef.current = rendererMode;
  }, [rendererMode]);
  useEffect(() => {
    transportModeRef.current = transportMode;
  }, [transportMode]);

  useEffect(() => {
    if (!iframeLoaded) return;
    const t1 = window.setTimeout(() => {
      postToStream({ type: "cloudrig:settings", settings: ctrlSettingsRef.current });
      postToStream({
        type: "cloudrig:quality",
        preset: qualityPresetRef.current,
        renderer: rendererModeRef.current,
        transport: transportModeRef.current,
        fps: streamFpsRef.current,
        codec: streamCodecRef.current,
      });
      postToStream({ type: "cloudrig:fit", mode: videoFitRef.current });
      postToStream({ type: "cloudrig:ping" });
    }, 600);
    const t2 = window.setTimeout(() => {
      postToStream({ type: "cloudrig:ping" });
    }, 2000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [iframeLoaded, postToStream]);

  // Flash timer pill for 5 seconds when gameplay starts AND every time overlay menu closes
  useEffect(() => {
    if (iframeLoaded && streamState === "ready") {
      flashTimerFor5s();
    }
  }, [iframeLoaded, streamState, flashTimerFor5s]);

  useEffect(() => {
    if (prevOverlayOpenRef.current && !overlayOpen && iframeLoaded && streamState === "ready") {
      flashTimerFor5s();
    }
    if (overlayOpen && peekTimerRef.current) {
      window.clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
      setPeekTimerVisible(false);
    }
    prevOverlayOpenRef.current = overlayOpen;
  }, [overlayOpen, iframeLoaded, streamState, flashTimerFor5s]);

  const isPlaying =
    session?.status === "active" &&
    remainingSeconds > 0 &&
    Boolean(session.stream_url);

  // Elapsed session timer: starts automatically once gameplay connects, never resets on overlay toggle
  useEffect(() => {
    if (!isPlaying) {
      elapsedStartedRef.current = false;
      return;
    }
    if (streamState === "ready" && iframeLoaded) {
      elapsedStartedRef.current = true;
    }
    if (!elapsedStartedRef.current) return;

    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isPlaying, streamState, iframeLoaded]);

  // Periodic ping refresh while overlay is open
  useEffect(() => {
    if (!overlayOpen || !isPlaying) return;
    void measurePing();
    const id = window.setInterval(() => void measurePing(), 5000);
    return () => window.clearInterval(id);
  }, [overlayOpen, isPlaying, measurePing]);

  // Keep screen awake during active gameplay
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
        // best-effort
      }
    }
    if (isPlaying) void requestWakeLock();
    else if (wakeLockRef.current) {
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

  // Track fullscreen state
  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  // Safe input release on page hide / tab switch
  useEffect(() => {
    const safeRelease = () => postToStream({ type: "cloudrig:reset" });
    window.addEventListener("pagehide", safeRelease);
    window.addEventListener("beforeunload", safeRelease);
    const onVis = () => {
      if (document.hidden) safeRelease();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      safeRelease();
      window.removeEventListener("pagehide", safeRelease);
      window.removeEventListener("beforeunload", safeRelease);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [postToStream]);

  const enterFullscreenLandscape = useCallback(async () => {
    setFullscreenNote(null);
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement && typeof el.requestFullscreen === "function") {
        await el.requestFullscreen();
      } else if (!el.requestFullscreen) {
        setFullscreenNote(
          "On iPhone Safari, tap Share → Add to Home Screen for fullscreen gameplay."
        );
      }
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        if (orientation?.lock) {
          await orientation.lock("landscape");
        }
      } catch {
        // Orientation lock unsupported on iOS Safari / desktop — portrait prompt covers it
      }
    } catch {
      setFullscreenNote("Rotate your phone sideways for the full landscape view.");
    }
  }, []);

  const toggleFullscreen = async () => {
    setFullscreenNote(null);
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    await enterFullscreenLandscape();
  };

  // Best-effort auto fullscreen/landscape when stream finishes connecting
  useEffect(() => {
    if (isPlaying && iframeLoaded && isTouchDevice) {
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        if (orientation?.lock) {
          void orientation.lock("landscape").catch(() => {});
        }
      } catch {
        // ignore
      }
    }
  }, [isPlaying, iframeLoaded, isTouchDevice]);

  const handleExitGame = useCallback(async () => {
    // Release every pressed button/stick immediately before unmounting
    postToStream({ type: "cloudrig:reset" });
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        unlock?: () => void;
      };
      orientation?.unlock?.();
    } catch {
      // ignore
    }
    router.push("/");
  }, [postToStream, router]);

  const handleCopySessionLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  // Loading state
  if (loading) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#111318] px-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#00b8d4]/30 bg-[#00b8d4]/10 text-[#8ee8f5]">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
        <h1 className="mt-5 font-display text-xl font-medium text-white">
          Loading your session...
        </h1>
        <p className="mt-1.5 text-sm text-[#a3a3a3]">
          Connecting securely to CloudRig Nepal
        </p>
      </div>
    );
  }

  // Error / Not Found state
  if (!session) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#111318] px-6 text-center">
        <div className="w-full max-w-md rounded-3xl border border-[#333333] bg-[#1c1c1c] p-7">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-500/15 text-rose-400">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-medium text-white">
            Session not found
          </h1>
          <p className="mt-2 text-sm text-[#a3a3a3]">
            {error || "This booking link is invalid or has expired."}
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void fetchSession();
              }}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#5c5c5c] bg-transparent px-5 text-sm font-medium text-white hover:border-white"
            >
              <RefreshCw className="h-4 w-4" />
              Retry
            </button>
            <Link
              href="/"
              className="brand-btn-primary inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm"
            >
              <ArrowLeft className="h-4 w-4" />
              Back home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // PENDING: Waiting for Admin Approval
  if (session.status === "pending") {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#111318] px-4 py-10">
        <div className="w-full max-w-md rounded-3xl border border-[#333333] bg-[#1c1c1c] p-6 text-center sm:p-8">
          <div className="mb-6 flex items-center justify-center gap-2 text-[11px] font-medium">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              Booked
            </span>
            <span className="h-px w-4 bg-[#333333]" />
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-amber-200">
              <Loader2 className="h-3 w-3 animate-spin" />
              Verifying
            </span>
            <span className="h-px w-4 bg-[#333333]" />
            <span className="inline-flex items-center gap-1 rounded-full border border-[#333333] bg-[#262626] px-2.5 py-1 text-[#a3a3a3]">
              Play
            </span>
          </div>

          <div className="relative mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-[#00b8d4]/40 bg-[#00b8d4]/10 text-[#8ee8f5]">
            <ShieldCheck className="h-9 w-9" />
          </div>

          <h1 className="mt-5 font-display text-2xl font-medium text-white sm:text-3xl">
            Waiting for approval
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#a3a3a3]">
            Keep this page open — your game launches directly in fullscreen
            landscape the moment your payment is verified.
          </p>

          <div className="mt-6 space-y-2.5 rounded-2xl border border-[#333333] bg-[#171717] p-4 text-left text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#a3a3a3]">Player</span>
              <span className="font-medium text-white">{session.player_name}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#a3a3a3]">Time Pack</span>
              <span className="font-medium text-[#8ee8f5]">
                {session.package_name ?? formatDurationLabel(session.duration_minutes)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#a3a3a3]">Amount</span>
              <span className="tabular font-display font-medium text-white">
                {formatNpr(session.amount_npr)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#a3a3a3]">Txn ID</span>
              <span className="max-w-[60%] truncate font-mono text-xs text-[#8ee8f5]">
                {session.transaction_id}
              </span>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-[#333333] bg-[#171717] px-3 py-2.5 text-xs text-[#d1d1d1]">
            <RotateCw className="h-3.5 w-3.5 shrink-0 text-[#8ee8f5]" />
            <span>Turn off portrait lock for landscape gameplay</span>
          </div>

          <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#333333] pt-4 text-xs">
            <button
              type="button"
              onClick={() => void handleCopySessionLink()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#333333] bg-[#171717] px-2.5 py-1.5 font-medium text-[#d1d1d1] hover:text-white"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Save link
                </>
              )}
            </button>
            <Link href="/" className="font-medium text-[#a3a3a3] hover:text-white">
              ← Back home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // REJECTED state
  if (session.status === "rejected") {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#111318] px-4 py-10">
        <div className="w-full max-w-md rounded-3xl border border-rose-500/30 bg-[#1c1c1c] p-7 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-500/15 text-rose-400">
            <XCircle className="h-8 w-8" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-medium text-white">
            Booking rejected
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#a3a3a3]">
            Payment could not be verified for reference{" "}
            <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-xs text-rose-300">
              {session.transaction_id}
            </code>
            . Reach out with your receipt or submit a new booking.
          </p>
          <Link
            href="/"
            className="brand-btn-primary mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
          >
            <Gamepad2 className="h-4 w-4" />
            Book again
          </Link>
        </div>
      </div>
    );
  }

  // ACTIVE & STREAM URL AUTHORIZED
  if (isPlaying && session.stream_url) {
    const isWarning = remainingSeconds <= 300;
    const isCritical = remainingSeconds <= 60;
    const showErrorOverlay = streamState === "error" || iframeTimedOut;
    const showConnectingOverlay =
      !showErrorOverlay && (streamState === "checking" || !iframeLoaded);
    const showRotatePrompt =
      isTouchDevice && isPortrait && !allowPortraitOverride && !showErrorOverlay;

    const controllerStatusLabel = physicalPadConnected
      ? physicalPadName || "Physical Controller"
      : virtualPadActive || ctrlSettings.mode === "touch"
      ? ctrlSettings.style === "dualsense"
        ? "PS5 DualSense Touch"
        : "Moonlight Built-In Pad"
      : "Keyboard & Mouse";

    return (
      <div
        ref={containerRef}
        className="relative h-[100dvh] w-screen overflow-hidden overscroll-none bg-[#090b0f] select-none touch-none"
      >
        {/* Direct Game Stream Iframe (NO Moonlight home UI) */}
        {streamState === "ready" && !frameBlocked && (
          <iframe
            ref={iframeRef}
            key={`${session.session_token}-${iframeKey}-${transportMode}`}
            src={effectiveStreamUrl || session.stream_url}
            title="CloudRig Live PS5 Stream"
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
            className={`h-full w-full touch-none border-0 bg-[#090b0f] transition-opacity duration-300 ${
              iframeLoaded && !showErrorOverlay ? "opacity-100" : "opacity-0"
            }`}
          />
        )}

        {/* Mobile Portrait Orientation Gate */}
        {showRotatePrompt && (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0d1016]/98 px-6 text-center backdrop-blur-md">
            <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-3xl border border-[#00b8d4]/40 bg-[#00b8d4]/10 text-[#8ee8f5]">
              <Smartphone className="h-11 w-11 animate-pulse -rotate-90 transition-transform duration-700" />
            </div>
            <h2 className="font-display text-2xl font-medium text-white">
              Rotate your phone to landscape to play.
            </h2>
            <p className="mt-2 max-w-xs text-sm text-[#a3a3a3]">
              Turn your phone sideways for fullscreen gameplay with full PS5
              DualSense controls.
            </p>
            <button
              type="button"
              onClick={() => void enterFullscreenLandscape()}
              className="brand-btn-primary mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-sm"
            >
              <Maximize2 className="h-4 w-4" />
              Enter Fullscreen &amp; Rotate
            </button>
            <button
              type="button"
              onClick={() => setAllowPortraitOverride(true)}
              className="mt-4 text-xs text-[#a3a3a3] underline underline-offset-4 hover:text-white"
            >
              Continue in portrait anyway
            </button>
            {fullscreenNote && (
              <p className="mt-3 max-w-xs text-xs text-amber-300">{fullscreenNote}</p>
            )}
          </div>
        )}

        {/* YouTube-style Shimmer Skeleton Loading Screen */}
        {showConnectingOverlay && !showRotatePrompt && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center overflow-hidden bg-[#0b0d12] px-6 text-center">
            {/* Top indeterminate cyan progress bar */}
            <div className="absolute left-0 right-0 top-0 h-[3px] overflow-hidden bg-white/10">
              <div className="h-full w-2/5 animate-pulse rounded-full bg-[#00b8d4]" />
            </div>
            {/* Ambient dark skeleton shimmer */}
            <div className="pointer-events-none absolute inset-0 animate-pulse bg-[#11151f]/60" />

            <div className="relative z-10 flex flex-col items-center gap-4">
              <div className="h-11 w-11 animate-spin rounded-full border-[3px] border-white/15 border-t-[#00b8d4]" />
              <div>
                <h2 className="font-display text-lg font-medium text-white">
                  Starting your game...
                </h2>
                <p className="mt-1 text-xs text-[#8b95a5]">
                  Preparing low-latency stream
                </p>
              </div>
              <div className="flex flex-col items-center gap-2">
                <div className="h-2 w-36 animate-pulse rounded-full bg-white/10" />
                <div className="h-2 w-24 animate-pulse rounded-full bg-white/10" />
              </div>
            </div>
          </div>
        )}

        {/* Stream Error / Reconnect Overlay */}
        {showErrorOverlay && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0d1016] px-4 py-10 text-center">
            <div className="w-full max-w-md rounded-3xl border border-amber-400/30 bg-[#171717] p-7">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/15 text-amber-300">
                <WifiOff className="h-8 w-8" />
              </div>
              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#333333] bg-[#1c1c1c] px-3 py-1 font-mono text-xs text-[#8ee8f5]">
                <Timer className="h-3.5 w-3.5" />
                Session Active · {formatCountdownMMSS(remainingSeconds)} left
              </div>
              <h2 className="mt-4 font-display text-2xl font-medium text-white">
                {frameBlocked
                  ? "Embedded stream blocked"
                  : iframeTimedOut
                  ? "Stream took too long to respond"
                  : "Stream server unreachable"}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#a3a3a3]">
                {streamError ||
                  "The host console stream is temporarily unreachable. Tap Retry to reconnect automatically."}
              </p>
              {isIOSClient && transportMode === "webrtc" && (
                <p className="mt-3 rounded-xl border border-[#00b8d4]/30 bg-[#00b8d4]/10 px-3 py-2 text-xs leading-relaxed text-[#8ee8f5]">
                  iPhone Safari &amp; Chrome require WebRTC UDP video. Connect on
                  the same Wi-Fi/Tailscale, or add a TURN server in{" "}
                  <code className="font-mono text-[11px]">server/config.json</code>{" "}
                  for remote 4G/5G play.
                </p>
              )}
              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => void checkStreamHealth()}
                  className="brand-btn-primary inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm"
                >
                  <RefreshCw className="h-4 w-4" />
                  Retry connection
                </button>
                <a
                  href={session.stream_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[#5c5c5c] px-4 text-sm font-medium text-white hover:border-white"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open directly
                </a>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* SINGLE FLOATING ARROW + 5-SECOND AUTO-HIDE TIMER PILL        */}
        {/* ============================================================ */}
        <div className="pointer-events-none fixed right-[max(0.65rem,env(safe-area-inset-right))] top-[max(0.65rem,env(safe-area-inset-top))] z-[60] flex items-center gap-2">
          {/* Timer pill appears for 5s on stream start & whenever menu closes, then hides inside menu */}
          <div
            className={`flex items-center gap-1.5 rounded-full border border-white/20 bg-[#12141a]/80 px-3 py-1.5 font-mono text-xs font-semibold tabular-nums shadow-lg backdrop-blur-md transition-all duration-300 ${
              peekTimerVisible && !overlayOpen
                ? "translate-x-0 opacity-100"
                : "pointer-events-none translate-x-3 opacity-0"
            } ${
              isCritical
                ? "border-rose-500/60 text-rose-300"
                : isWarning
                ? "border-amber-500/50 text-amber-300"
                : "text-white"
            }`}
            aria-hidden={!(peekTimerVisible && !overlayOpen)}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isCritical ? "animate-ping bg-rose-400" : isWarning ? "bg-amber-400" : "bg-[#00b8d4]"
              }`}
            />
            <span>{formatCountdownMMSS(remainingSeconds)}</span>
          </div>

          <button
            type="button"
            onClick={() => setOverlayOpen((v) => !v)}
            aria-expanded={overlayOpen}
            aria-label={overlayOpen ? "Hide gaming overlay" : "Open gaming overlay"}
            className={`pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition ${
              overlayOpen
                ? "border-[#00b8d4] bg-[#00b8d4] text-[#061418]"
                : isCritical
                ? "border-rose-500/70 bg-rose-950/75 text-rose-200"
                : "border-white/25 bg-[#12141a]/65 text-white/90 hover:border-[#8ee8f5]"
            }`}
          >
            {overlayOpen ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Backdrop click closes overlay */}
        {overlayOpen && (
          <div
            onClick={() => setOverlayOpen(false)}
            className="fixed inset-0 z-[50] bg-black/45 backdrop-blur-[2px]"
          />
        )}

        {/* ============================================================ */}
        {/* FULLY SCROLLABLE PS5 / MOONLIGHT GAMING OVERLAY              */}
        {/* ============================================================ */}
        <aside
          className={`fixed bottom-0 right-0 top-0 z-[55] h-[100dvh] w-[min(100vw,340px)] touch-pan-y overflow-y-auto overscroll-contain border-l border-[#333333] bg-[#14161c]/96 text-white shadow-2xl backdrop-blur-xl transition-transform duration-300 ease-out [-webkit-overflow-scrolling:touch] ${
            overlayOpen ? "translate-x-0" : "pointer-events-none translate-x-full"
          }`}
          aria-hidden={!overlayOpen}
        >
          {/* Compact Header & Timers (scrolls smoothly on short landscape phones) */}
          <div className="border-b border-[#2b2e38] px-4 pb-3.5 pt-4 pr-14">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  streamState === "ready" && iframeLoaded
                    ? "bg-emerald-400"
                    : "bg-amber-400"
                }`}
              />
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#a3a3a3]">
                {streamState === "ready" && iframeLoaded ? "Connected" : "Connecting"}
                {pingMs !== null ? ` · ${pingMs} ms` : ""}
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-[#2b2e38] bg-[#1c1f27] px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-[#a3a3a3]">
                  Elapsed
                </p>
                <p className="tabular font-mono text-base font-semibold text-white">
                  {formatCountdown(elapsedSeconds)}
                </p>
              </div>
              <div
                className={`rounded-xl border px-3 py-2 ${
                  isCritical
                    ? "border-rose-500/50 bg-rose-950/40"
                    : isWarning
                    ? "border-amber-500/40 bg-amber-950/30"
                    : "border-[#00b8d4]/35 bg-[#00b8d4]/10"
                }`}
              >
                <p className="text-[10px] uppercase tracking-wider text-[#a3a3a3]">
                  Remaining
                </p>
                <p
                  className={`tabular font-mono text-base font-semibold ${
                    isCritical
                      ? "text-rose-300"
                      : isWarning
                      ? "text-amber-300"
                      : "text-[#8ee8f5]"
                  }`}
                >
                  {formatCountdownMMSS(remainingSeconds)}
                </p>
              </div>
            </div>

            <div className="mt-2 flex items-center gap-2 rounded-xl border border-[#2b2e38] bg-[#1c1f27] px-3 py-1.5 text-xs">
              <Gamepad2 className="h-3.5 w-3.5 shrink-0 text-[#8ee8f5]" />
              <span className="truncate text-[#e6e6e6]">{controllerStatusLabel}</span>
            </div>
          </div>

          {/* Overlay Tabs */}
          <div className="sticky top-0 z-10 grid grid-cols-2 border-b border-[#2b2e38] bg-[#14161c]/95 text-xs font-medium backdrop-blur">
            <button
              type="button"
              onClick={() => setActiveTab("controller")}
              className={`flex items-center justify-center gap-1.5 py-2.5 transition ${
                activeTab === "controller"
                  ? "border-b-2 border-[#00b8d4] text-white"
                  : "text-[#a3a3a3] hover:text-white"
              }`}
            >
              <Gamepad2 className="h-3.5 w-3.5" />
              Controller
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("stream")}
              className={`flex items-center justify-center gap-1.5 py-2.5 transition ${
                activeTab === "stream"
                  ? "border-b-2 border-[#00b8d4] text-white"
                  : "text-[#a3a3a3] hover:text-white"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Stream
            </button>
          </div>

          {/* Settings Body (scrolls freely inside aside with generous bottom padding) */}
          <div className="space-y-4 px-4 py-4 text-xs">
            {activeTab === "controller" ? (
              <>
                {/* Controller Style (Moonlight Built-in vs PS5 DualSense) */}
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[#d1d1d1]">
                    On-Screen Style
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: "moonlight", label: "Moonlight Classic" },
                        { id: "dualsense", label: "PS5 DualSense" },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => updateCtrlSettings({ style: st.id })}
                        className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
                          ctrlSettings.style === st.id
                            ? "border-[#00b8d4] bg-[#00b8d4]/15 text-[#8ee8f5]"
                            : "border-[#2b2e38] bg-[#1c1f27] text-[#d1d1d1] hover:border-[#5c5c5c]"
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Input Mode */}
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[#d1d1d1]">
                    Input Mode
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: "auto", label: "Auto" },
                        { id: "touch", label: "Touch Pad" },
                        { id: "physical", label: "Bluetooth Pad" },
                        { id: "kbm", label: "Key / Mouse" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateCtrlSettings({ mode: m.id })}
                        className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
                          ctrlSettings.mode === m.id
                            ? "border-[#00b8d4] bg-[#00b8d4]/15 text-[#8ee8f5]"
                            : "border-[#2b2e38] bg-[#1c1f27] text-[#d1d1d1] hover:border-[#5c5c5c]"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Button Size */}
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-[#d1d1d1]">Button Size</span>
                    <span className="tabular text-[#8ee8f5]">
                      {Math.round(ctrlSettings.scale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={ctrlSettings.scale}
                    onChange={(e) =>
                      updateCtrlSettings({ scale: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#00b8d4]"
                  />
                </div>

                {/* Joystick Sensitivity */}
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-[#d1d1d1]">Joystick Sensitivity</span>
                    <span className="tabular text-[#8ee8f5]">
                      {Math.round(ctrlSettings.sensitivity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.6}
                    step={0.05}
                    value={ctrlSettings.sensitivity}
                    onChange={(e) =>
                      updateCtrlSettings({ sensitivity: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#00b8d4]"
                  />
                </div>

                {/* Dead-zone */}
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-[#d1d1d1]">Stick Dead-Zone</span>
                    <span className="tabular text-[#8ee8f5]">
                      {Math.round(ctrlSettings.deadzone * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.04}
                    max={0.25}
                    step={0.01}
                    value={ctrlSettings.deadzone}
                    onChange={(e) =>
                      updateCtrlSettings({ deadzone: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#00b8d4]"
                  />
                </div>

                {/* Opacity */}
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-[#d1d1d1]">Overlay Opacity</span>
                    <span className="tabular text-[#8ee8f5]">
                      {Math.round(ctrlSettings.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={1.0}
                    step={0.05}
                    value={ctrlSettings.opacity}
                    onChange={(e) =>
                      updateCtrlSettings({ opacity: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#00b8d4]"
                  />
                </div>

                {/* Button Mapping */}
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[#d1d1d1]">
                    Button Mapping
                  </label>
                  <select
                    value={ctrlSettings.mapping}
                    onChange={(e) =>
                      updateCtrlSettings({
                        mapping: e.target.value as ButtonMapping,
                      })
                    }
                    className="h-9 w-full rounded-lg border border-[#333333] bg-[#1c1f27] px-2.5 text-xs text-white outline-none focus:border-[#00b8d4]"
                  >
                    <option value="standard">Standard PS5 DualSense</option>
                    <option value="swap_xo">Swap ✕ (Cross) ↔ ○ (Circle)</option>
                    <option value="swap_triggers">Swap L1↔L2 &amp; R1↔R2</option>
                    <option value="swap_sticks">Swap Left ↔ Right Stick</option>
                  </select>
                </div>

                {/* Vibration Toggle */}
                <button
                  type="button"
                  onClick={() =>
                    updateCtrlSettings({ vibration: !ctrlSettings.vibration })
                  }
                  className="flex w-full items-center justify-between rounded-xl border border-[#2b2e38] bg-[#1c1f27] px-3 py-2.5"
                >
                  <span className="flex items-center gap-2 text-[#e6e6e6]">
                    <Vibrate className="h-4 w-4 text-[#8ee8f5]" />
                    Vibration / Haptics
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      ctrlSettings.vibration
                        ? "bg-[#00b8d4]/20 text-[#8ee8f5]"
                        : "bg-[#2b2e38] text-[#a3a3a3]"
                    }`}
                  >
                    {ctrlSettings.vibration ? "ON" : "OFF"}
                  </span>
                </button>

                {/* Reset All Controls Safety Button */}
                <button
                  type="button"
                  onClick={() => postToStream({ type: "cloudrig:reset" })}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#333333] bg-[#1c1f27] py-2 text-[11px] font-medium text-[#d1d1d1] hover:border-[#00b8d4] hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Release All Stuck Inputs
                </button>
              </>
            ) : (
              <>
                {/* Screen Scale (Removes left/right black bars on wide phones!) */}
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[#d1d1d1]">
                    Screen Size (Remove Black Bars)
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: "fit", label: "Fit" },
                        { id: "fill", label: "Fill Zoom" },
                        { id: "stretch", label: "Stretch" },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => applyVideoFit(s.id)}
                        className={`rounded-lg border px-2 py-2 text-[11px] font-medium transition ${
                          videoFit === s.id
                            ? "border-[#00b8d4] bg-[#00b8d4]/15 text-[#8ee8f5]"
                            : "border-[#2b2e38] bg-[#1c1f27] text-[#d1d1d1] hover:border-[#5c5c5c]"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-[#a3a3a3]">
                    {videoFit === "fit"
                      ? "Original 16:9 ratio (black bars on ultra-wide phones)."
                      : videoFit === "fill"
                      ? "Fills full screen edge-to-edge with natural proportions (no side bars)."
                      : "Stretches game to cover 100% of your phone screen (no bars, full HUD visible)."}
                  </p>
                </div>

                {/* Streaming Quality Preset */}
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[#d1d1d1]">
                    Streaming Quality Preset
                  </label>
                  <div className="space-y-1.5">
                    {(
                      [
                        {
                          id: "low_latency",
                          title: "Low Latency (4G / Mobile)",
                          desc: "720p · 60 FPS · 5 Mbps · Fastest start",
                        },
                        {
                          id: "balanced",
                          title: "Balanced (Smooth — Recommended)",
                          desc: "720p · 60 FPS · 8 Mbps · Zero stutter",
                        },
                        {
                          id: "hd",
                          title: "HD Quality (Wi-Fi / WebRTC)",
                          desc: "1080p · 60 FPS · 16 Mbps · Sharpest",
                        },
                      ] as const
                    ).map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => applyQualityPreset(q.id)}
                        className={`flex w-full flex-col rounded-xl border p-3 text-left transition ${
                          qualityPreset === q.id
                            ? "border-[#00b8d4] bg-[#00b8d4]/15"
                            : "border-[#2b2e38] bg-[#1c1f27] hover:border-[#5c5c5c]"
                        }`}
                      >
                        <span className="font-medium text-white">{q.title}</span>
                        <span className="mt-0.5 text-[11px] text-[#a3a3a3]">
                          {q.desc}
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-[10px] text-[#a3a3a3]">
                    Tap Reload Stream below to apply a new resolution/bitrate.
                  </p>
                </div>

                {/* Frame Rate & Video Codec (Lower Latency & Smoother Motion) */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-[#d1d1d1]">
                      Frame Rate
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      {([60, 120] as const).map((fpsVal) => (
                        <button
                          key={fpsVal}
                          type="button"
                          onClick={() => applyStreamFps(fpsVal)}
                          className={`rounded-lg border px-2 py-2 text-[11px] font-medium transition ${
                            streamFps === fpsVal
                              ? "border-[#00b8d4] bg-[#00b8d4]/15 text-[#8ee8f5]"
                              : "border-[#2b2e38] bg-[#1c1f27] text-[#d1d1d1] hover:border-[#5c5c5c]"
                          }`}
                        >
                          {fpsVal} FPS
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-[#d1d1d1]">
                      Video Codec
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          { id: "h264", label: "H.264" },
                          { id: "h265", label: "H.265" },
                        ] as const
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => applyStreamCodec(c.id)}
                          className={`rounded-lg border px-2 py-2 text-[11px] font-medium transition ${
                            streamCodec === c.id
                              ? "border-[#00b8d4] bg-[#00b8d4]/15 text-[#8ee8f5]"
                              : "border-[#2b2e38] bg-[#1c1f27] text-[#d1d1d1] hover:border-[#5c5c5c]"
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <p className="-mt-2 text-[10px] text-[#a3a3a3]">
                  <strong>120 FPS</strong> halves frame delay on 120 Hz phones. <strong>H.265</strong> looks sharper at lower bandwidth on supported Android/Desktop. Tap Reload to apply.
                </p>

                {/* Connection Transport */}
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[#d1d1d1]">
                    Connection Mode
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: "websocket", label: "WebSocket" },
                        { id: "auto", label: "Auto" },
                        { id: "webrtc", label: "WebRTC" },
                      ] as const
                    ).map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => applyTransportMode(tr.id)}
                        className={`rounded-lg border px-2 py-2 text-[11px] font-medium transition ${
                          transportMode === tr.id
                            ? "border-[#00b8d4] bg-[#00b8d4]/15 text-[#8ee8f5]"
                            : "border-[#2b2e38] bg-[#1c1f27] text-[#d1d1d1] hover:border-[#5c5c5c]"
                        }`}
                      >
                        {tr.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-[#a3a3a3]">
                    <strong>WebSocket</strong> connects in ~1s on all Android &amp; Desktop networks (no router setup needed). Switch to <strong>Auto / WebRTC</strong> only once UDP 50700–50750 is forwarded on the router. <strong>iPhone</strong> always uses WebRTC + Video (HW).
                  </p>
                </div>

                {/* Video Renderer (fixes "video stream null" on incompatible browsers!) */}
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[#d1d1d1]">
                    Video Renderer (Fix black/null video)
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: "auto", label: "Auto" },
                        { id: "video", label: "Video (HW)" },
                        { id: "canvas", label: "Canvas" },
                      ] as const
                    ).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => applyRendererMode(r.id)}
                        className={`rounded-lg border px-2 py-2 text-[11px] font-medium transition ${
                          rendererMode === r.id
                            ? "border-[#00b8d4] bg-[#00b8d4]/15 text-[#8ee8f5]"
                            : "border-[#2b2e38] bg-[#1c1f27] text-[#d1d1d1] hover:border-[#5c5c5c]"
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[10px] text-[#a3a3a3]">
                    If video shows black or null, choose <strong>Video (HW)</strong> and tap Reload.
                  </p>
                </div>

                {/* Connection Details */}
                <div className="rounded-xl border border-[#2b2e38] bg-[#1c1f27] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[#a3a3a3]">
                      <Wifi className="h-3.5 w-3.5" /> Ping
                    </span>
                    <span className="tabular font-mono text-white">
                      {pingMs !== null ? `${pingMs} ms` : "Checking..."}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a3a3a3]">Orientation</span>
                    <span className="text-white">
                      {isPortrait ? "Portrait" : "Landscape"}
                    </span>
                  </div>
                </div>

                {/* Display & Stream Actions */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#333333] bg-[#1c1f27] font-medium text-white hover:border-[#00b8d4]"
                  >
                    {isFullscreen ? (
                      <>
                        <Minimize2 className="h-3.5 w-3.5" />
                        Exit Full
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
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#333333] bg-[#1c1f27] font-medium text-white hover:border-[#00b8d4]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reload
                  </button>
                </div>

                {fullscreenNote && (
                  <p className="text-[10px] leading-snug text-amber-300">
                    {fullscreenNote}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => {
                    postToStream({ type: "cloudrig:toggle-sidebar" });
                    setOverlayOpen(false);
                  }}
                  className="w-full rounded-xl border border-[#2b2e38] py-2 text-[11px] text-[#a3a3a3] hover:text-white"
                >
                  Open Advanced Stream Menu
                </button>
              </>
            )}
          </div>

          {/* Footer: Exit Game (scrolls smoothly inside aside — never blocks mobile scrolling!) */}
          <div className="border-t border-[#2b2e38] px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
            <button
              type="button"
              onClick={() => setConfirmExitOpen(true)}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 text-sm font-medium text-rose-200 transition hover:bg-rose-500/25"
            >
              <LogOut className="h-4 w-4" />
              Exit Game
            </button>
          </div>
        </aside>

        {/* Exit Confirmation Modal */}
        {confirmExitOpen && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
            <div className="w-full max-w-xs rounded-2xl border border-[#333333] bg-[#1c1c1c] p-5 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-rose-500/15 text-rose-300">
                <X className="h-5 w-5" />
              </div>
              <h2 className="font-display text-lg font-medium text-white">
                Exit Game?
              </h2>
              <p className="mt-1.5 text-xs text-[#a3a3a3]">
                All controller inputs will be released safely. Your session
                remains resumable until{" "}
                <span className="tabular text-white">
                  {formatCountdownMMSS(remainingSeconds)}
                </span>{" "}
                runs out.
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmExitOpen(false)}
                  className="h-10 flex-1 rounded-xl border border-[#5c5c5c] text-xs font-medium text-white hover:border-white"
                >
                  Keep playing
                </button>
                <button
                  type="button"
                  onClick={() => void handleExitGame()}
                  className="h-10 flex-1 rounded-xl bg-rose-500 text-xs font-semibold text-white hover:bg-rose-400"
                >
                  Exit game
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Active status without configured stream_url
  if (
    session.status === "active" &&
    remainingSeconds > 0 &&
    !session.stream_url
  ) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#111318] px-4 py-10">
        <div className="w-full max-w-md rounded-3xl border border-amber-500/30 bg-[#1c1c1c] p-7 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/15 text-amber-300">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-medium text-white">
            Stream not configured
          </h1>
          <p className="mt-2 text-sm text-[#a3a3a3]">
            Your session is active ({formatCountdownMMSS(remainingSeconds)}{" "}
            left), waiting for the host stream connection.
          </p>
          <button
            type="button"
            onClick={() => void fetchSession()}
            className="brand-btn-primary mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm"
          >
            <RefreshCw className="h-4 w-4" />
            Check again
          </button>
        </div>
      </div>
    );
  }

  // COMPLETED / FORCE_STOPPED / TIME EXPIRED (iframe completely unmounted)
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#111318] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-[#333333] bg-[#1c1c1c] p-7 text-center sm:p-8">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-[#333333] bg-[#171717] text-[#8ee8f5]">
          <Clock className="h-8 w-8" />
        </div>

        <h1 className="mt-5 font-display text-2xl font-medium text-white sm:text-3xl">
          Session ended
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#a3a3a3]">
          {session.status === "force_stopped"
            ? "Your session was stopped by the host. Reach out if you have any questions."
            : "Your game time is up and all controls were safely disconnected. Thanks for playing!"}
        </p>

        <div className="mt-6 space-y-2.5 rounded-2xl border border-[#333333] bg-[#171717] p-4 text-left text-sm">
          <div className="flex items-center justify-between">
            <span className="text-[#a3a3a3]">Player</span>
            <span className="font-medium text-white">{session.player_name}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a3a3a3]">Time Elapsed</span>
            <span className="tabular font-mono text-[#8ee8f5]">
              {elapsedSeconds > 0
                ? formatCountdown(elapsedSeconds)
                : formatDurationLabel(session.duration_minutes)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a3a3a3]">Amount</span>
            <span className="tabular font-display font-medium text-white">
              {formatNpr(session.amount_npr)}
            </span>
          </div>
        </div>

        <Link
          href="/"
          className="brand-btn-primary mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
        >
          <Gamepad2 className="h-4 w-4" />
          Return to CloudRig
        </Link>
      </div>
    </div>
  );
}
