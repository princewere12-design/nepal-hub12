"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Gamepad2,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Settings,
  Shield,
  Square,
  Timer,
  Wallet,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import { StatusBadge } from "./StatusBadge";
import { AdminBookingsPanel } from "./AdminBookingsPanel";
import {
  formatCountdownMMSS,
  formatDateTimeShort,
  formatDurationLabel,
  formatNpr,
  formatRelativeAge,
} from "@/lib/format";
import type {
  AdminDashboardResponse,
  AdminSessionView,
  PackageRow,
} from "@/lib/types";
import type { StreamProbeResult } from "@/lib/stream-probe";

interface AdminDashboardClientProps {
  initialAuthenticated: boolean;
}

type Feedback = { type: "success" | "error"; message: string } | null;

function StatusPill({ status }: { status: AdminSessionView["status"] }) {
  const styles: Record<AdminSessionView["status"], string> = {
    pending: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    active: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    completed: "border-slate-500/30 bg-slate-500/10 text-slate-300",
    force_stopped: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    rejected: "border-rose-500/20 bg-rose-500/10 text-rose-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${styles[status]}`}
    >
      {status.replace("_", " ")}
    </span>
  );
}

export function AdminDashboardClient({
  initialAuthenticated,
}: AdminDashboardClientProps) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [data, setData] = useState<AdminDashboardResponse | null>(null);
  const [loading, setLoading] = useState(initialAuthenticated);
  const [activeRemaining, setActiveRemaining] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  // Screenshot lightbox
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState<string>("");

  // Settings form state
  const [streamUrlDraft, setStreamUrlDraft] = useState("");
  const [qrUrlDraft, setQrUrlDraft] = useState("");
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingStream, setTestingStream] = useState(false);
  const [streamTestResult, setStreamTestResult] =
    useState<StreamProbeResult | null>(null);
  const [copiedTxnId, setCopiedTxnId] = useState<string | null>(null);

  // Package edit state
  const [editingPackages, setEditingPackages] = useState<Record<string, PackageRow>>({});
  const [newPkg, setNewPkg] = useState({
    name: "",
    duration_minutes: 60,
    price_npr: 100,
    sort_order: 4,
  });
  const [creatingPkg, setCreatingPkg] = useState(false);

  const showToast = (type: "success" | "error", message: string) => {
    setFeedback({ type, message });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.message === message ? null : curr));
    }, 4000);
  };

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/dashboard", { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        setData(null);
        setLoading(false);
        return;
      }
      if (!res.ok) {
        throw new Error("Failed to fetch dashboard data.");
      }
      const payload = (await res.json()) as AdminDashboardResponse;
      setData(payload);
      setActiveRemaining(payload.active_session?.remaining_seconds ?? 0);

      // Only overwrite config drafts when user isn't actively editing them
      if (!settingsDirty) {
        setStreamUrlDraft(payload.config.stream_url || "");
        setQrUrlDraft(payload.config.qr_image_url || "");
      }

      // Sync package edit drafts for packages not yet customized locally
      setEditingPackages((prev) => {
        const next = { ...prev };
        for (const p of payload.packages) {
          if (!next[p.id]) {
            next[p.id] = { ...p };
          }
        }
        return next;
      });
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not refresh dashboard."
      );
    } finally {
      setLoading(false);
    }
  }, [settingsDirty]);

  useEffect(() => {
    if (!authenticated) return;
    void fetchDashboard();
    const pollId = window.setInterval(() => {
      void fetchDashboard();
    }, 5000);
    return () => window.clearInterval(pollId);
  }, [authenticated, fetchDashboard]);

  // Smooth local 1-second tick for active session countdown
  useEffect(() => {
    if (!data?.active_session) return;
    const tickId = window.setInterval(() => {
      setActiveRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(tickId);
  }, [data?.active_session?.id]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(payload.error || "Login failed.");
      }
      setPassword("");
      setLoading(true);
      setAuthenticated(true);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
    setData(null);
  };

  const postAction = async (
    url: string,
    body: Record<string, unknown>,
    successMsg: string,
    key: string
  ) => {
    setBusyId(key);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.status === 401) {
        setAuthenticated(false);
        return false;
      }
      if (!res.ok) {
        throw new Error(payload.error || "Action failed.");
      }
      showToast("success", successMsg);
      await fetchDashboard();
      return true;
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Something went wrong."
      );
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    const ok = await postAction(
      "/api/admin/config",
      {
        stream_url: streamUrlDraft.trim(),
        qr_image_url: qrUrlDraft.trim(),
      },
      "Stream URL & QR settings saved.",
      "config"
    );
    if (ok) {
      setSettingsDirty(false);
      setStreamTestResult(null);
    }
    setSavingConfig(false);
  };

  const handleTestStreamUrl = async () => {
    const candidate = streamUrlDraft.trim();
    if (!candidate) {
      showToast("error", "Enter a Stream URL first.");
      return;
    }
    setTestingStream(true);
    setStreamTestResult(null);
    try {
      const res = await fetch("/api/admin/stream-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stream_url: candidate }),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const payload = (await res.json()) as StreamProbeResult & { error?: string };
      if (!res.ok) {
        throw new Error(payload.error || "Could not test URL.");
      }
      setStreamTestResult(payload);
    } catch (err) {
      setStreamTestResult({
        reachable: false,
        frame_blocked: false,
        status: null,
        reason: err instanceof Error ? err.message : "Test failed.",
      });
    } finally {
      setTestingStream(false);
    }
  };

  const handleCopyTxn = async (txn: string) => {
    try {
      await navigator.clipboard.writeText(txn);
      setCopiedTxnId(txn);
      window.setTimeout(() => setCopiedTxnId((v) => (v === txn ? null : v)), 1500);
    } catch {
      // ignore
    }
  };

  const handleSavePackage = async (pkgId: string) => {
    const draft = editingPackages[pkgId];
    if (!draft) return;
    await postAction(
      "/api/admin/packages",
      {
        action: "update",
        id: draft.id,
        name: draft.name,
        duration_minutes: Number(draft.duration_minutes),
        price_npr: Number(draft.price_npr),
        is_active: draft.is_active,
        sort_order: Number(draft.sort_order),
      },
      `Saved package "${draft.name}".`,
      `pkg-${pkgId}`
    );
  };

  const handleCreatePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPkg.name.trim()) {
      showToast("error", "Enter a package name.");
      return;
    }
    setCreatingPkg(true);
    const ok = await postAction(
      "/api/admin/packages",
      {
        action: "create",
        name: newPkg.name.trim(),
        duration_minutes: Number(newPkg.duration_minutes),
        price_npr: Number(newPkg.price_npr),
        is_active: true,
        sort_order: Number(newPkg.sort_order),
      },
      `Created package "${newPkg.name.trim()}".`,
      "pkg-create"
    );
    if (ok) {
      setNewPkg({
        name: "",
        duration_minutes: 60,
        price_npr: 100,
        sort_order: (data?.packages.length ?? 3) + 1,
      });
    }
    setCreatingPkg(false);
  };

  // LOGIN GATE
  if (!authenticated) {
    return (
      <div className="gaming-grid-bg flex min-h-[100dvh] items-center justify-center px-4">
        <div className="glass-card w-full max-w-sm rounded-3xl p-7">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 via-teal-400 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/25">
              <Shield className="h-7 w-7" />
            </div>
            <h1 className="mt-4 font-display text-2xl font-bold text-white">
              Admin Console
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Enter your operator password to approve players and manage the PC.
            </p>
          </div>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
              >
                Admin Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="h-12 w-full rounded-xl border border-white/15 bg-black/45 pl-10 pr-11 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loginLoading}
              className="btn-primary-gradient flex h-12 w-full items-center justify-center gap-2 rounded-xl font-display text-sm font-bold transition disabled:opacity-60"
            >
              {loginLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                "Unlock Dashboard"
              )}
            </button>
          </form>

          <div className="mt-5 text-center">
            <Link
              href="/"
              className="text-xs text-slate-400 transition hover:text-emerald-300"
            >
              ← Back to Player Storefront
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const activeSession = data?.active_session ?? null;
  const pendingSessions = data?.pending_sessions ?? [];
  const recentSessions = data?.recent_sessions ?? [];

  const activeProgressPct = activeSession
    ? Math.min(
        100,
        Math.max(
          0,
          (activeRemaining / Math.max(1, activeSession.duration_minutes * 60)) *
            100
        )
      )
    : 0;

  return (
    <div className="gaming-grid-bg min-h-[100dvh] text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#05070c]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950">
              <Gamepad2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-base font-bold leading-none text-white sm:text-lg">
                CloudRig Admin
              </h1>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Heartbeat:{" "}
                <span className={data?.is_online ? "text-emerald-400" : "text-rose-400"}>
                  {formatRelativeAge(data?.heartbeat_age_seconds ?? null)}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {data && (
              <StatusBadge
                status={data.computed_pc_status}
                remainingSeconds={activeRemaining}
                compact
              />
            )}
            <button
              type="button"
              onClick={() => void fetchDashboard()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition hover:bg-white/10"
              title="Refresh now"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <Link
              href="/"
              target="_blank"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition hover:bg-white/10"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Storefront</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Toast Feedback */}
      {feedback && (
        <div
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-medium shadow-2xl backdrop-blur-md transition-all sm:bottom-6 sm:right-6 ${
            feedback.type === "success"
              ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-200"
              : "border-rose-500/40 bg-rose-950/90 text-rose-200"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
          )}
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="ml-1 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {loading && !data ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
          </div>
        ) : (
          <>
            {/* KPI Summary Cards */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              <div className="glass-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-slate-400">
                    Pending Approvals
                  </p>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
                    <Clock className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2 font-display text-3xl font-bold tabular-nums text-amber-300">
                  {data?.stats.pending_count ?? 0}
                </p>
              </div>
              <div className="glass-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-slate-400">
                    Active Session
                  </p>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                    <Activity className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2 font-display text-2xl font-bold tabular-nums text-emerald-300 sm:text-3xl">
                  {activeSession ? formatCountdownMMSS(activeRemaining) : "Idle"}
                </p>
              </div>
              <div className="glass-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-slate-400">
                    Today Revenue
                  </p>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300">
                    <Wallet className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2 font-display text-2xl font-bold tabular-nums text-white sm:text-3xl">
                  {formatNpr(data?.stats.today_revenue_npr ?? 0)}
                </p>
              </div>
              <div className="glass-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-slate-400">
                    Completed Today
                  </p>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-cyan-200">
                    <CheckCircle2 className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2 font-display text-3xl font-bold tabular-nums text-cyan-300">
                  {data?.stats.completed_today_count ?? 0}
                </p>
              </div>
            </section>

            {/* Active Session Control Panel */}
            <section className="glass-card rounded-3xl p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
                  <Timer className="h-5 w-5 text-emerald-400" />
                  Active Session Control
                </h2>
                {activeSession && (
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                    Live Now
                  </span>
                )}
              </div>

              {activeSession ? (
                <div className="space-y-4">
                  <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div className="space-y-1">
                      <p className="font-display text-xl font-bold text-white">
                        {activeSession.player_name}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                        <span>Phone: {activeSession.player_phone}</span>
                        <span>
                          Pack:{" "}
                          <strong className="text-slate-200">
                            {activeSession.package_name ??
                              formatDurationLabel(activeSession.duration_minutes)}
                          </strong>
                        </span>
                        <span className="font-mono text-cyan-300">
                          Txn: {activeSession.transaction_id}
                        </span>
                        <span className="font-semibold text-emerald-300">
                          {formatNpr(activeSession.amount_npr)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-baseline gap-2 md:text-right">
                      <span className="text-xs uppercase tracking-wider text-slate-400">
                        Time Left
                      </span>
                      <span
                        className={`font-mono text-4xl font-bold tabular-nums ${
                          activeRemaining <= 60
                            ? "text-rose-400"
                            : activeRemaining <= 300
                            ? "text-amber-300"
                            : "text-emerald-400"
                        }`}
                      >
                        {formatCountdownMMSS(activeRemaining)}
                      </span>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${
                        activeRemaining <= 60
                          ? "bg-rose-500"
                          : activeRemaining <= 300
                          ? "bg-amber-400"
                          : "bg-gradient-to-r from-emerald-400 to-cyan-400"
                      }`}
                      style={{ width: `${activeProgressPct}%` }}
                    />
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() =>
                        void postAction(
                          "/api/admin/extend",
                          { session_id: activeSession.id, minutes: 15 },
                          "Added +15 minutes to active session.",
                          `ext15-${activeSession.id}`
                        )
                      }
                      className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/15 px-4 text-sm font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      15 Min
                    </button>

                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() =>
                        void postAction(
                          "/api/admin/extend",
                          { session_id: activeSession.id, minutes: 30 },
                          "Added +30 minutes to active session.",
                          `ext30-${activeSession.id}`
                        )
                      }
                      className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      30 Min
                    </button>

                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => {
                        const confirmed = window.confirm(
                          `Force stop ${activeSession.player_name}'s session immediately? This will disconnect their stream and trigger the Windows lockdown agent.`
                        );
                        if (!confirmed) return;
                        void postAction(
                          "/api/admin/stop",
                          { session_id: activeSession.id },
                          "Session force-stopped. Agent will lock PC on next poll.",
                          `stop-${activeSession.id}`
                        );
                      }}
                      className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-rose-600 px-5 text-sm font-bold text-white shadow-lg shadow-rose-600/25 transition hover:bg-rose-500 disabled:opacity-50 md:ml-auto"
                    >
                      <Square className="h-4 w-4 fill-current" />
                      Force Stop Now
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-slate-950/50 py-8 text-center">
                  <Clock className="mb-2 h-8 w-8 text-slate-600" />
                  <p className="text-sm font-medium text-slate-300">
                    No active session right now
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Approve a pending booking below to start the timer and unlock
                    the stream.
                  </p>
                </div>
              )}
            </section>

            {/* Pending Bookings Queue */}
            <section className="glass-card rounded-3xl p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-white">
                  Pending Bookings Queue
                </h2>
                {activeSession && pendingSessions.length > 0 && (
                  <span className="text-xs text-amber-300">
                    Stop current session before approving next player
                  </span>
                )}
              </div>

              {pendingSessions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 bg-slate-950/40 py-8 text-center text-sm text-slate-500">
                  All caught up — no pending bookings waiting for approval.
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {pendingSessions.map((booking) => (
                    <div
                      key={booking.id}
                      className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-500/20 bg-slate-950/70 p-4"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-display text-base font-bold text-white">
                              {booking.player_name}
                            </p>
                            <p className="text-xs text-slate-400">
                              {booking.player_phone} •{" "}
                              {formatDateTimeShort(booking.created_at)}
                            </p>
                          </div>
                          <span className="font-display text-lg font-bold text-emerald-300">
                            {formatNpr(booking.amount_npr)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-200">
                            {booking.package_name ??
                              formatDurationLabel(booking.duration_minutes)}{" "}
                            ({booking.duration_minutes}m)
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyTxn(booking.transaction_id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1 font-mono text-cyan-200 transition hover:bg-cyan-500/20"
                            title="Copy transaction ID"
                          >
                            Txn: {booking.transaction_id}
                            {copiedTxnId === booking.transaction_id ? (
                              <Check className="h-3 w-3 text-emerald-300" />
                            ) : (
                              <Copy className="h-3 w-3 opacity-70" />
                            )}
                          </button>
                        </div>

                        {booking.screenshot_signed_url ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewUrl(booking.screenshot_signed_url);
                              setPreviewTitle(
                                `${booking.player_name} — ${formatNpr(
                                  booking.amount_npr
                                )} (${booking.transaction_id})`
                              );
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/50 hover:text-cyan-200"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View Payment Screenshot
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                            <ImageIcon className="h-3.5 w-3.5" />
                            No screenshot uploaded
                          </span>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={Boolean(activeSession) || busyId !== null}
                          onClick={() =>
                            void postAction(
                              "/api/admin/approve",
                              { session_id: booking.id },
                              `Approved ${booking.player_name}! Timer started.`,
                              `approve-${booking.id}`
                            )
                          }
                          title={
                            activeSession
                              ? "Cannot approve while another session is active"
                              : "Approve payment and start timer"
                          }
                          className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-400 px-3 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {busyId === `approve-${booking.id}` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Check className="h-4 w-4" />
                          )}
                          Approve & Start Timer
                        </button>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => {
                            if (
                              !window.confirm(
                                `Reject ${booking.player_name}'s booking?`
                              )
                            )
                              return;
                            void postAction(
                              "/api/admin/reject",
                              { session_id: booking.id },
                              `Rejected ${booking.player_name}'s booking.`,
                              `reject-${booking.id}`
                            );
                          }}
                          className="inline-flex h-10 items-center justify-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-40"
                        >
                          <XCircle className="h-4 w-4" />
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Settings Panel: Stream URL, QR Code, Packages */}
            <section className="grid gap-6 lg:grid-cols-12">
              {/* Stream & QR Config */}
              <form
                onSubmit={handleSaveConfig}
                className="glass-card space-y-4 rounded-3xl p-5 sm:p-6 lg:col-span-5"
              >
                <div className="flex items-center gap-2">
                  <Settings className="h-5 w-5 text-cyan-400" />
                  <h2 className="font-display text-lg font-bold text-white">
                    Stream & Payment Settings
                  </h2>
                </div>

                <div>
                  <label
                    htmlFor="stream_url"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
                  >
                    WebRTC Stream URL (HTTPS)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="stream_url"
                      type="url"
                      value={streamUrlDraft}
                      onChange={(e) => {
                        setStreamUrlDraft(e.target.value);
                        setSettingsDirty(true);
                        setStreamTestResult(null);
                      }}
                      placeholder="https://stream.yourdomain.com"
                      className="h-11 min-w-0 flex-1 rounded-xl border border-white/15 bg-black/45 px-3.5 font-mono text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-400"
                    />
                    <button
                      type="button"
                      disabled={testingStream || !streamUrlDraft.trim()}
                      onClick={() => void handleTestStreamUrl()}
                      className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/12 px-3 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-40"
                    >
                      {testingStream ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wifi className="h-3.5 w-3.5" />
                      )}
                      Test
                    </button>
                  </div>

                  {streamTestResult && (
                    <div
                      className={`mt-2 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                        streamTestResult.reachable && !streamTestResult.frame_blocked
                          ? "border-emerald-400/35 bg-emerald-500/12 text-emerald-200"
                          : "border-rose-400/35 bg-rose-500/12 text-rose-200"
                      }`}
                    >
                      {streamTestResult.reachable && !streamTestResult.frame_blocked ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
                      ) : (
                        <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
                      )}
                      <span>
                        {streamTestResult.reachable && !streamTestResult.frame_blocked
                          ? `Stream is live & embeddable (HTTP ${streamTestResult.status ?? "OK"}).`
                          : streamTestResult.reason || "Stream URL is unreachable."}
                      </span>
                    </div>
                  )}

                  <p className="mt-1.5 text-[11px] text-slate-400">
                    Your Cloudflare Tunnel HTTPS URL serving moonlight-web. Click{" "}
                    <strong>Test</strong> before approving players to avoid a blank
                    stream screen.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="qr_image_url"
                    className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-300"
                  >
                    eSewa / Fonepay QR Image URL
                  </label>
                  <input
                    id="qr_image_url"
                    type="text"
                    value={qrUrlDraft}
                    onChange={(e) => {
                      setQrUrlDraft(e.target.value);
                      setSettingsDirty(true);
                    }}
                    placeholder="https://... or /qr.jpg"
                    className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3.5 font-mono text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-400"
                  />
                </div>

                {qrUrlDraft ? (
                  <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/70 p-3">
                    <div className="rounded-xl bg-white p-1.5">
                      <img
                        src={qrUrlDraft}
                        alt="QR preview"
                        className="h-16 w-16 object-contain"
                      />
                    </div>
                    <div className="text-xs text-slate-400">
                      <p className="font-medium text-slate-200">QR Preview</p>
                      <p className="mt-0.5">Shown on the customer checkout page.</p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 rounded-xl border border-dashed border-white/15 bg-slate-950/40 p-3 text-xs text-slate-500">
                    <QrCode className="h-4 w-4" />
                    Paste a direct image link or public path to display your QR.
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 text-sm font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
                >
                  {savingConfig ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Settings
                </button>
              </form>

              {/* Packages Editor */}
              <div className="glass-card space-y-4 rounded-3xl p-5 sm:p-6 lg:col-span-7">
                <h2 className="font-display text-lg font-bold text-white">
                  Packages & Pricing (NPR)
                </h2>

                <div className="space-y-2.5">
                  {(data?.packages ?? []).map((pkg) => {
                    const draft = editingPackages[pkg.id] ?? pkg;
                    return (
                      <div
                        key={pkg.id}
                        className="grid grid-cols-12 items-center gap-2 rounded-2xl border border-white/10 bg-slate-950/60 p-3"
                      >
                        <input
                          type="text"
                          value={draft.name}
                          onChange={(e) =>
                            setEditingPackages((prev) => ({
                              ...prev,
                              [pkg.id]: { ...draft, name: e.target.value },
                            }))
                          }
                          aria-label="Package name"
                          className="col-span-5 h-9 rounded-lg border border-white/15 bg-slate-900 px-2.5 text-xs text-white sm:col-span-4"
                        />
                        <div className="col-span-3 flex items-center gap-1 sm:col-span-2">
                          <input
                            type="number"
                            min={5}
                            max={1440}
                            value={draft.duration_minutes}
                            onChange={(e) =>
                              setEditingPackages((prev) => ({
                                ...prev,
                                [pkg.id]: {
                                  ...draft,
                                  duration_minutes: Number(e.target.value),
                                },
                              }))
                            }
                            aria-label="Duration minutes"
                            className="h-9 w-full rounded-lg border border-white/15 bg-slate-900 px-2 text-xs text-white"
                          />
                          <span className="text-[10px] text-slate-500">m</span>
                        </div>
                        <div className="col-span-4 flex items-center gap-1 sm:col-span-2">
                          <span className="text-[10px] text-slate-500">Rs</span>
                          <input
                            type="number"
                            min={0}
                            value={draft.price_npr}
                            onChange={(e) =>
                              setEditingPackages((prev) => ({
                                ...prev,
                                [pkg.id]: {
                                  ...draft,
                                  price_npr: Number(e.target.value),
                                },
                              }))
                            }
                            aria-label="Price NPR"
                            className="h-9 w-full rounded-lg border border-white/15 bg-slate-900 px-2 text-xs text-white"
                          />
                        </div>
                        <label className="col-span-6 flex items-center gap-1.5 text-xs text-slate-300 sm:col-span-2">
                          <input
                            type="checkbox"
                            checked={draft.is_active}
                            onChange={(e) =>
                              setEditingPackages((prev) => ({
                                ...prev,
                                [pkg.id]: {
                                  ...draft,
                                  is_active: e.target.checked,
                                },
                              }))
                            }
                            className="h-4 w-4 rounded accent-emerald-400"
                          />
                          Active
                        </label>
                        <button
                          type="button"
                          disabled={busyId === `pkg-${pkg.id}`}
                          onClick={() => void handleSavePackage(pkg.id)}
                          className="col-span-6 inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-semibold text-white transition hover:bg-emerald-500 hover:text-slate-950 sm:col-span-2"
                        >
                          {busyId === `pkg-${pkg.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Save className="h-3.5 w-3.5" />
                          )}
                          Save
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Add New Package */}
                <form
                  onSubmit={handleCreatePackage}
                  className="grid grid-cols-12 items-end gap-2 rounded-2xl border border-dashed border-white/15 bg-slate-950/40 p-3"
                >
                  <div className="col-span-12 sm:col-span-4">
                    <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                      New Package
                    </label>
                    <input
                      type="text"
                      value={newPkg.name}
                      onChange={(e) =>
                        setNewPkg((p) => ({ ...p, name: e.target.value }))
                      }
                      placeholder="e.g. 3 Hours"
                      className="h-9 w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 text-xs text-white"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-3">
                    <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                      Minutes
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={1440}
                      value={newPkg.duration_minutes}
                      onChange={(e) =>
                        setNewPkg((p) => ({
                          ...p,
                          duration_minutes: Number(e.target.value),
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 text-xs text-white"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-3">
                    <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                      Price (Rs)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={newPkg.price_npr}
                      onChange={(e) =>
                        setNewPkg((p) => ({
                          ...p,
                          price_npr: Number(e.target.value),
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 text-xs text-white"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <button
                      type="submit"
                      disabled={creatingPkg}
                      className="inline-flex h-9 w-full items-center justify-center gap-1 rounded-lg bg-cyan-400 px-2.5 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                </form>
              </div>
            </section>

            {/* SaaS Advance Bookings, Queue & Multi-PC Manager */}
            <AdminBookingsPanel
              onPreviewScreenshot={(url, title) => {
                setPreviewUrl(url);
                setPreviewTitle(title);
              }}
            />

            {/* Recent History Table */}
            <section className="glass-card rounded-3xl p-5 sm:p-6">
              <h2 className="mb-4 font-display text-lg font-bold text-white">
                Recent Sessions History
              </h2>

              {recentSessions.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No past sessions yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                        <th className="pb-2.5 pr-4">Player</th>
                        <th className="pb-2.5 pr-4">Pack</th>
                        <th className="pb-2.5 pr-4">Amount</th>
                        <th className="pb-2.5 pr-4">Transaction ID</th>
                        <th className="pb-2.5 pr-4">Status</th>
                        <th className="pb-2.5 pr-4">Created</th>
                        <th className="pb-2.5 text-right">Proof</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {recentSessions.map((s) => (
                        <tr key={s.id} className="hover:bg-white/[0.02]">
                          <td className="py-3 pr-4">
                            <p className="font-medium text-white">
                              {s.player_name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {s.player_phone}
                            </p>
                          </td>
                          <td className="py-3 pr-4 text-slate-300">
                            {s.package_name ??
                              formatDurationLabel(s.duration_minutes)}
                          </td>
                          <td className="py-3 pr-4 font-semibold text-emerald-300">
                            {formatNpr(s.amount_npr)}
                          </td>
                          <td className="py-3 pr-4 font-mono text-cyan-300">
                            {s.transaction_id}
                          </td>
                          <td className="py-3 pr-4">
                            <StatusPill status={s.status} />
                          </td>
                          <td className="py-3 pr-4 text-slate-400">
                            {formatDateTimeShort(s.created_at)}
                          </td>
                          <td className="py-3 text-right">
                            {s.screenshot_signed_url ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewUrl(s.screenshot_signed_url);
                                  setPreviewTitle(
                                    `${s.player_name} — ${s.transaction_id}`
                                  );
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/10"
                              >
                                <Eye className="h-3 w-3" />
                                View
                              </button>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Screenshot Lightbox Modal */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setPreviewUrl(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-2xl overflow-auto rounded-3xl border border-white/15 bg-slate-900 p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="truncate text-sm font-semibold text-white">
                {previewTitle}
              </p>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-slate-200 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewUrl}
              alt="Payment Screenshot"
              className="mx-auto max-h-[75vh] w-auto rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
