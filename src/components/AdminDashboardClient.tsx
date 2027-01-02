"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Settings,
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
type AdminTab = "overview" | "bookings" | "settings" | "history";

function StatusPill({ status }: { status: AdminSessionView["status"] }) {
  const styles: Record<AdminSessionView["status"], string> = {
    pending: "border-amber-500/35 bg-amber-500/12 text-amber-300",
    active: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
    completed: "border-[#5c5c5c]/50 bg-[#262626] text-[#d1d1d1]",
    force_stopped: "border-rose-500/35 bg-rose-500/12 text-rose-300",
    rejected: "border-rose-500/25 bg-rose-500/10 text-rose-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${styles[status]}`}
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

  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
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
      if (!res.ok) throw new Error("Failed to fetch dashboard data.");
      const payload = (await res.json()) as AdminDashboardResponse;
      setData(payload);
      setActiveRemaining(payload.active_session?.remaining_seconds ?? 0);

      if (!settingsDirty) {
        setStreamUrlDraft(payload.config.stream_url || "");
        setQrUrlDraft(payload.config.qr_image_url || "");
      }

      setEditingPackages((prev) => {
        const next = { ...prev };
        for (const p of payload.packages) {
          if (!next[p.id]) next[p.id] = { ...p };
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
    const pollId = window.setInterval(() => void fetchDashboard(), 5000);
    return () => window.clearInterval(pollId);
  }, [authenticated, fetchDashboard]);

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
      if (!res.ok) throw new Error(payload.error || "Login failed.");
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
      if (!res.ok) throw new Error(payload.error || "Action failed.");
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
      if (!res.ok) throw new Error(payload.error || "Could not test URL.");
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

  // =========================================================================
  // LOGIN GATE (Clean Solid Charcoal + Official Logo)
  // =========================================================================
  if (!authenticated) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#171717] px-4">
        <div className="w-full max-w-sm rounded-[24px] border border-[#333333] bg-[#1c1c1c] p-7">
          <div className="flex flex-col items-center text-center">
            <img
              src="/images/logo-mark.png"
              alt="CloudRig Nepal"
              className="h-12 w-auto object-contain"
            />
            <h1 className="mt-4 font-display text-2xl font-medium tracking-tight text-white">
              Admin Console
            </h1>
            <p className="mt-1 text-xs text-[#a3a3a3]">
              Sign in to approve payments, monitor sessions, and manage settings.
            </p>
          </div>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-[#d1d1d1]"
              >
                Admin Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a3a3a3]" />
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="h-12 w-full rounded-[12px] border border-[#333333] bg-[#111111] pl-10 pr-11 text-sm text-white placeholder-[#666666] outline-none transition focus:border-[#00b8d4]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#a3a3a3] transition hover:bg-white/10 hover:text-white"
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
              className="brand-btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-[12px] text-sm disabled:opacity-60"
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
              className="text-xs text-[#a3a3a3] transition hover:text-[#8ee8f5]"
            >
              ← Back to Storefront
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

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    {
      id: "overview",
      label: "Overview",
      icon: <LayoutDashboard className="h-4 w-4" />,
      badge: pendingSessions.length > 0 ? pendingSessions.length : undefined,
    },
    {
      id: "bookings",
      label: "Bookings & PCs",
      icon: <CalendarClock className="h-4 w-4" />,
    },
    {
      id: "settings",
      label: "Settings",
      icon: <Settings className="h-4 w-4" />,
    },
    {
      id: "history",
      label: "History",
      icon: <History className="h-4 w-4" />,
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-[#171717] text-white">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-[#333333] bg-[#171717]/92 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex h-16 items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src="/images/logo-mark.png"
                alt="CloudRig Nepal"
                className="h-7 w-auto shrink-0 object-contain"
              />
              <div className="min-w-0">
                <h1 className="truncate font-display text-base font-medium leading-tight text-white">
                  CloudRig Admin
                </h1>
                <p className="truncate text-[11px] text-[#a3a3a3]">
                  Heartbeat:{" "}
                  <span
                    className={
                      data?.is_online ? "text-emerald-400" : "text-rose-400"
                    }
                  >
                    {formatRelativeAge(data?.heartbeat_age_seconds ?? null)}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {data && (
                <div className="hidden sm:block">
                  <StatusBadge
                    status={data.computed_pc_status}
                    remainingSeconds={activeRemaining}
                    compact
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => void fetchDashboard()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#333333] bg-[#1c1c1c] px-2.5 text-xs font-medium text-[#d1d1d1] transition hover:border-[#5c5c5c] hover:text-white sm:px-3"
                title="Refresh now"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Refresh</span>
              </button>
              <Link
                href="/"
                target="_blank"
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#333333] bg-[#1c1c1c] px-2.5 text-xs font-medium text-[#d1d1d1] transition hover:border-[#5c5c5c] hover:text-white sm:px-3"
                title="Open storefront"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Site</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-rose-500/30 bg-rose-500/10 px-2.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 sm:px-3"
                title="Logout"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>

          {/* Sticky Tab Bar (clean horizontal scroll on small phones) */}
          <nav
            aria-label="Admin sections"
            className="-mb-px flex gap-1 overflow-x-auto pb-0"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-medium transition sm:px-4 sm:text-[13px] ${
                    active
                      ? "border-[#00b8d4] text-white"
                      : "border-transparent text-[#a3a3a3] hover:text-white"
                  }`}
                >
                  <span className={active ? "text-[#8ee8f5]" : ""}>
                    {tab.icon}
                  </span>
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && (
                    <span className="tabular rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Toast Feedback */}
      {feedback && (
        <div
          className={`fixed bottom-4 left-4 right-4 z-50 flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-medium shadow-2xl backdrop-blur-md sm:left-auto sm:right-6 sm:bottom-6 sm:max-w-sm sm:text-sm ${
            feedback.type === "success"
              ? "border-emerald-500/40 bg-emerald-950/95 text-emerald-200"
              : "border-rose-500/40 bg-rose-950/95 text-rose-200"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
          )}
          <span className="flex-1">{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 pb-12 sm:space-y-6 sm:px-6 sm:py-6">
        {loading && !data ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-[#8ee8f5]" />
          </div>
        ) : (
          <>
            {/* Mobile Live Status Pill */}
            {data && (
              <div className="flex items-center justify-between rounded-[14px] border border-[#333333] bg-[#1c1c1c] px-3.5 py-2.5 sm:hidden">
                <span className="text-xs text-[#a3a3a3]">Console Status</span>
                <StatusBadge
                  status={data.computed_pc_status}
                  remainingSeconds={activeRemaining}
                  compact
                />
              </div>
            )}

            {/* ============================================================= */}
            {/* TAB: OVERVIEW (KPIs + Active Session + Pending Queue)         */}
            {/* ============================================================= */}
            {activeTab === "overview" && (
              <>
                {/* KPI Cards */}
                <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-4">
                  <div className="rounded-[18px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-5">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium text-[#a3a3a3] sm:text-xs">
                        Pending
                      </p>
                      <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-amber-500/15 text-amber-300">
                        <Clock className="h-4 w-4" />
                      </span>
                    </div>
                    <p className="tabular mt-2 font-display text-2xl font-medium text-amber-300 sm:text-3xl">
                      {data?.stats.pending_count ?? 0}
                    </p>
                  </div>

                  <div className="rounded-[18px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-5">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium text-[#a3a3a3] sm:text-xs">
                        Active Session
                      </p>
                      <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-emerald-500/15 text-emerald-300">
                        <Activity className="h-4 w-4" />
                      </span>
                    </div>
                    <p className="tabular mt-2 font-display text-2xl font-medium text-emerald-300 sm:text-3xl">
                      {activeSession ? formatCountdownMMSS(activeRemaining) : "Idle"}
                    </p>
                  </div>

                  <div className="rounded-[18px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-5">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium text-[#a3a3a3] sm:text-xs">
                        Today Revenue
                      </p>
                      <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#00b8d4]/15 text-[#8ee8f5]">
                        <Wallet className="h-4 w-4" />
                      </span>
                    </div>
                    <p className="tabular mt-2 font-display text-xl font-medium text-white sm:text-3xl">
                      {formatNpr(data?.stats.today_revenue_npr ?? 0)}
                    </p>
                  </div>

                  <div className="rounded-[18px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-5">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium text-[#a3a3a3] sm:text-xs">
                        Completed Today
                      </p>
                      <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#262626] text-[#d1d1d1]">
                        <CheckCircle2 className="h-4 w-4" />
                      </span>
                    </div>
                    <p className="tabular mt-2 font-display text-2xl font-medium text-[#8ee8f5] sm:text-3xl">
                      {data?.stats.completed_today_count ?? 0}
                    </p>
                  </div>
                </section>

                {/* Active Session Control */}
                <section className="rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-6">
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 font-display text-base font-medium text-white sm:text-lg">
                      <Timer className="h-5 w-5 text-[#8ee8f5]" />
                      Active Session Control
                    </h2>
                    {activeSession && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                        Live Now
                      </span>
                    )}
                  </div>

                  {activeSession ? (
                    <div className="space-y-4">
                      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                        <div className="min-w-0 space-y-1.5">
                          <p className="truncate font-display text-xl font-medium text-white">
                            {activeSession.player_name}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#a3a3a3]">
                            <span className="rounded-md border border-[#333333] bg-[#171717] px-2 py-0.5 text-[#d1d1d1]">
                              {activeSession.player_phone}
                            </span>
                            <span className="rounded-md border border-[#333333] bg-[#171717] px-2 py-0.5 text-[#e6e6e6]">
                              {activeSession.package_name ??
                                formatDurationLabel(activeSession.duration_minutes)}
                            </span>
                            <span className="rounded-md border border-[#333333] bg-[#171717] px-2 py-0.5 font-mono text-[#8ee8f5]">
                              {activeSession.transaction_id}
                            </span>
                            <span className="tabular rounded-md border border-[#333333] bg-[#171717] px-2 py-0.5 font-medium text-white">
                              {formatNpr(activeSession.amount_npr)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-baseline justify-between rounded-[14px] border border-[#333333] bg-[#171717] px-4 py-2.5 md:block md:text-right">
                          <span className="text-[11px] uppercase tracking-wider text-[#a3a3a3] md:block">
                            Time Left
                          </span>
                          <span
                            className={`tabular font-mono text-3xl font-semibold sm:text-4xl ${
                              activeRemaining <= 60
                                ? "text-rose-400"
                                : activeRemaining <= 300
                                ? "text-amber-300"
                                : "text-[#8ee8f5]"
                            }`}
                          >
                            {formatCountdownMMSS(activeRemaining)}
                          </span>
                        </div>
                      </div>

                      {/* Solid progress bar */}
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#2a2a2a]">
                        <div
                          className={`h-full rounded-full transition-all duration-700 ${
                            activeRemaining <= 60
                              ? "bg-rose-500"
                              : activeRemaining <= 300
                              ? "bg-amber-400"
                              : "bg-[#00b8d4]"
                          }`}
                          style={{ width: `${activeProgressPct}%` }}
                        />
                      </div>

                      {/* Action Buttons */}
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-2.5">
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
                          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-[11px] border border-[#00b8d4]/40 bg-[#00b8d4]/15 px-4 text-xs font-medium text-[#8ee8f5] transition hover:bg-[#00b8d4]/25 disabled:opacity-50 sm:text-sm"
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
                          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-[11px] border border-emerald-500/40 bg-emerald-500/15 px-4 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50 sm:text-sm"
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
                          className="col-span-2 inline-flex h-11 items-center justify-center gap-1.5 rounded-[11px] bg-rose-600 px-5 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50 sm:ml-auto sm:text-sm"
                        >
                          <Square className="h-3.5 w-3.5 fill-current" />
                          Force Stop Now
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-[#333333] bg-[#171717] py-9 text-center px-4">
                      <Clock className="mb-2 h-7 w-7 text-[#5c5c5c]" />
                      <p className="text-sm font-medium text-[#d1d1d1]">
                        No active session right now
                      </p>
                      <p className="mt-1 text-xs text-[#a3a3a3]">
                        Approve a pending booking below to start the timer and unlock the stream.
                      </p>
                    </div>
                  )}
                </section>

                {/* Pending Bookings Queue */}
                <section className="rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-6">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-base font-medium text-white sm:text-lg">
                      Pending Bookings Queue ({pendingSessions.length})
                    </h2>
                    {activeSession && pendingSessions.length > 0 && (
                      <span className="text-xs text-amber-300">
                        Stop active session before approving the next player
                      </span>
                    )}
                  </div>

                  {pendingSessions.length === 0 ? (
                    <div className="rounded-[14px] border border-dashed border-[#333333] bg-[#171717] py-8 text-center text-xs text-[#a3a3a3]">
                      All caught up — no pending bookings waiting for approval.
                    </div>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2">
                      {pendingSessions.map((booking) => (
                        <div
                          key={booking.id}
                          className="flex flex-col justify-between gap-4 rounded-[16px] border border-amber-500/25 bg-[#171717] p-4"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate font-display text-base font-medium text-white">
                                  {booking.player_name}
                                </p>
                                <p className="text-xs text-[#a3a3a3]">
                                  {booking.player_phone} •{" "}
                                  {formatDateTimeShort(booking.created_at)}
                                </p>
                              </div>
                              <span className="tabular shrink-0 font-display text-lg font-medium text-white">
                                {formatNpr(booking.amount_npr)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="rounded-lg border border-[#333333] bg-[#262626] px-2.5 py-1 text-[#e6e6e6]">
                                {booking.package_name ??
                                  formatDurationLabel(booking.duration_minutes)}{" "}
                                ({booking.duration_minutes}m)
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyTxn(booking.transaction_id)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#00b8d4]/35 bg-[#00b8d4]/10 px-2.5 py-1 font-mono text-[#8ee8f5] transition hover:bg-[#00b8d4]/20"
                                title="Copy transaction ID"
                              >
                                <span className="max-w-[160px] truncate sm:max-w-[200px]">
                                  {booking.transaction_id}
                                </span>
                                {copiedTxnId === booking.transaction_id ? (
                                  <Check className="h-3 w-3 shrink-0 text-emerald-300" />
                                ) : (
                                  <Copy className="h-3 w-3 shrink-0 opacity-75" />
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
                                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#333333] bg-[#262626] px-3 py-1.5 text-xs font-medium text-[#e6e6e6] transition hover:border-[#00b8d4] hover:text-[#8ee8f5]"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                View Payment Proof
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs text-[#737373]">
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
                              className="brand-btn-primary inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              {busyId === `approve-${booking.id}` ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Check className="h-4 w-4" />
                              )}
                              Approve &amp; Start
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
                              className="inline-flex h-10 items-center justify-center gap-1 rounded-[10px] border border-rose-500/35 bg-rose-500/10 px-3.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-40"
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
              </>
            )}

            {/* ============================================================= */}
            {/* TAB: ADVANCE BOOKINGS, QUEUE & CONSOLES                       */}
            {/* ============================================================= */}
            {activeTab === "bookings" && (
              <AdminBookingsPanel
                onPreviewScreenshot={(url, title) => {
                  setPreviewUrl(url);
                  setPreviewTitle(title);
                }}
              />
            )}

            {/* ============================================================= */}
            {/* TAB: SETTINGS (Stream URL, QR Code, Packages)                 */}
            {/* ============================================================= */}
            {activeTab === "settings" && (
              <section className="grid gap-5 lg:grid-cols-12">
                {/* Stream & QR Config */}
                <form
                  onSubmit={handleSaveConfig}
                  className="space-y-4 rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-5 sm:p-6 lg:col-span-5"
                >
                  <div className="flex items-center gap-2">
                    <Settings className="h-5 w-5 text-[#8ee8f5]" />
                    <h2 className="font-display text-lg font-medium text-white">
                      Stream &amp; Payment Settings
                    </h2>
                  </div>

                  <div>
                    <label
                      htmlFor="stream_url"
                      className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-[#d1d1d1]"
                    >
                      Stream URL (HTTPS)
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
                        className="h-11 min-w-0 flex-1 rounded-[10px] border border-[#333333] bg-[#111111] px-3 font-mono text-xs text-white placeholder-[#666666] outline-none focus:border-[#00b8d4]"
                      />
                      <button
                        type="button"
                        disabled={testingStream || !streamUrlDraft.trim()}
                        onClick={() => void handleTestStreamUrl()}
                        className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[10px] border border-[#00b8d4]/40 bg-[#00b8d4]/15 px-3 text-xs font-medium text-[#8ee8f5] transition hover:bg-[#00b8d4]/25 disabled:opacity-40"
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

                    <p className="mt-1.5 text-[11px] text-[#a3a3a3]">
                      Updated automatically by your Windows host agent. Click{" "}
                      <strong>Test</strong> to confirm reachability.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="qr_image_url"
                      className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-[#d1d1d1]"
                    >
                      Payment QR Image URL
                    </label>
                    <input
                      id="qr_image_url"
                      type="text"
                      value={qrUrlDraft}
                      onChange={(e) => {
                        setQrUrlDraft(e.target.value);
                        setSettingsDirty(true);
                      }}
                      placeholder="/qr.jpg or https://..."
                      className="h-11 w-full rounded-[10px] border border-[#333333] bg-[#111111] px-3 font-mono text-xs text-white placeholder-[#666666] outline-none focus:border-[#00b8d4]"
                    />
                  </div>

                  {qrUrlDraft ? (
                    <div className="flex items-center gap-3 rounded-[14px] border border-[#333333] bg-[#171717] p-3">
                      <div className="rounded-xl bg-white p-1.5">
                        <img
                          src={qrUrlDraft}
                          alt="QR preview"
                          className="h-16 w-16 object-contain"
                        />
                      </div>
                      <div className="text-xs text-[#a3a3a3]">
                        <p className="font-medium text-white">QR Preview</p>
                        <p className="mt-0.5">Shown on the checkout page.</p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 rounded-xl border border-dashed border-[#333333] bg-[#171717] p-3 text-xs text-[#a3a3a3]">
                      <QrCode className="h-4 w-4" />
                      Paste a direct image path or URL to display your QR.
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="brand-btn-primary inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] text-sm disabled:opacity-50"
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
                <div className="space-y-4 rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-5 sm:p-6 lg:col-span-7">
                  <h2 className="font-display text-lg font-medium text-white">
                    Packages &amp; Pricing (NPR)
                  </h2>

                  <div className="space-y-2.5">
                    {(data?.packages ?? []).map((pkg) => {
                      const draft = editingPackages[pkg.id] ?? pkg;
                      return (
                        <div
                          key={pkg.id}
                          className="grid grid-cols-12 items-center gap-2 rounded-[14px] border border-[#333333] bg-[#171717] p-3"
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
                            className="col-span-12 h-9 rounded-lg border border-[#333333] bg-[#111111] px-2.5 text-xs text-white outline-none focus:border-[#00b8d4] sm:col-span-4"
                          />
                          <div className="col-span-6 flex items-center gap-1 sm:col-span-2">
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
                              className="h-9 w-full rounded-lg border border-[#333333] bg-[#111111] px-2 text-xs text-white outline-none focus:border-[#00b8d4]"
                            />
                            <span className="text-[10px] text-[#a3a3a3]">m</span>
                          </div>
                          <div className="col-span-6 flex items-center gap-1 sm:col-span-2">
                            <span className="text-[10px] text-[#a3a3a3]">Rs</span>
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
                              className="h-9 w-full rounded-lg border border-[#333333] bg-[#111111] px-2 text-xs text-white outline-none focus:border-[#00b8d4]"
                            />
                          </div>
                          <label className="col-span-6 flex items-center gap-1.5 text-xs text-[#d1d1d1] sm:col-span-2">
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
                              className="h-4 w-4 rounded accent-[#00b8d4]"
                            />
                            Active
                          </label>
                          <button
                            type="button"
                            disabled={busyId === `pkg-${pkg.id}`}
                            onClick={() => void handleSavePackage(pkg.id)}
                            className="col-span-6 inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-[#262626] px-2.5 text-xs font-medium text-white transition hover:bg-[#00b8d4] hover:text-[#061418] sm:col-span-2"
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
                    className="grid grid-cols-12 items-end gap-2 rounded-[14px] border border-dashed border-[#333333] bg-[#171717] p-3"
                  >
                    <div className="col-span-12 sm:col-span-4">
                      <label className="mb-1 block text-[10px] uppercase tracking-wider text-[#a3a3a3]">
                        New Package
                      </label>
                      <input
                        type="text"
                        value={newPkg.name}
                        onChange={(e) =>
                          setNewPkg((p) => ({ ...p, name: e.target.value }))
                        }
                        placeholder="e.g. 3 Hours"
                        className="h-9 w-full rounded-lg border border-[#333333] bg-[#111111] px-2.5 text-xs text-white outline-none focus:border-[#00b8d4]"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-3">
                      <label className="mb-1 block text-[10px] uppercase tracking-wider text-[#a3a3a3]">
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
                        className="h-9 w-full rounded-lg border border-[#333333] bg-[#111111] px-2.5 text-xs text-white outline-none focus:border-[#00b8d4]"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-3">
                      <label className="mb-1 block text-[10px] uppercase tracking-wider text-[#a3a3a3]">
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
                        className="h-9 w-full rounded-lg border border-[#333333] bg-[#111111] px-2.5 text-xs text-white outline-none focus:border-[#00b8d4]"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <button
                        type="submit"
                        disabled={creatingPkg}
                        className="brand-btn-primary inline-flex h-9 w-full items-center justify-center gap-1 rounded-lg px-2.5 text-xs disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    </div>
                  </form>
                </div>
              </section>
            )}

            {/* ============================================================= */}
            {/* TAB: RECENT HISTORY (Cards on Mobile, Table on Desktop)       */}
            {/* ============================================================= */}
            {activeTab === "history" && (
              <section className="rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-6">
                <h2 className="mb-4 font-display text-lg font-medium text-white">
                  Recent Sessions History ({recentSessions.length})
                </h2>

                {recentSessions.length === 0 ? (
                  <p className="rounded-[14px] border border-dashed border-[#333333] bg-[#171717] py-8 text-center text-sm text-[#a3a3a3]">
                    No past sessions yet.
                  </p>
                ) : (
                  <>
                    {/* Mobile Card View (< md) */}
                    <div className="space-y-2.5 md:hidden">
                      {recentSessions.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-[14px] border border-[#333333] bg-[#171717] p-3.5 text-xs space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-white">
                                {s.player_name}
                              </p>
                              <p className="text-[11px] text-[#a3a3a3]">
                                {s.player_phone}
                              </p>
                            </div>
                            <StatusPill status={s.status} />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#a3a3a3]">
                            <span>
                              {s.package_name ?? formatDurationLabel(s.duration_minutes)}{" "}
                              • <strong className="tabular text-white">{formatNpr(s.amount_npr)}</strong>
                            </span>
                            <span>{formatDateTimeShort(s.created_at)}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#2a2a2a]">
                            <span className="truncate font-mono text-[11px] text-[#8ee8f5]">
                              {s.transaction_id}
                            </span>
                            {s.screenshot_signed_url && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewUrl(s.screenshot_signed_url);
                                  setPreviewTitle(
                                    `${s.player_name} — ${s.transaction_id}`
                                  );
                                }}
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#333333] bg-[#262626] px-2.5 py-1 text-[11px] text-[#e6e6e6]"
                              >
                                <Eye className="h-3 w-3" />
                                Proof
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Table View (>= md) */}
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full min-w-[640px] text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#333333] text-[10px] uppercase tracking-wider text-[#a3a3a3]">
                            <th className="pb-2.5 pr-4">Player</th>
                            <th className="pb-2.5 pr-4">Pack</th>
                            <th className="pb-2.5 pr-4">Amount</th>
                            <th className="pb-2.5 pr-4">Transaction ID</th>
                            <th className="pb-2.5 pr-4">Status</th>
                            <th className="pb-2.5 pr-4">Created</th>
                            <th className="pb-2.5 text-right">Proof</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2a2a2a]">
                          {recentSessions.map((s) => (
                            <tr key={s.id} className="hover:bg-white/[0.02]">
                              <td className="py-3 pr-4">
                                <p className="font-medium text-white">
                                  {s.player_name}
                                </p>
                                <p className="text-[11px] text-[#a3a3a3]">
                                  {s.player_phone}
                                </p>
                              </td>
                              <td className="py-3 pr-4 text-[#d1d1d1]">
                                {s.package_name ??
                                  formatDurationLabel(s.duration_minutes)}
                              </td>
                              <td className="tabular py-3 pr-4 font-semibold text-white">
                                {formatNpr(s.amount_npr)}
                              </td>
                              <td className="py-3 pr-4 font-mono text-[#8ee8f5]">
                                {s.transaction_id}
                              </td>
                              <td className="py-3 pr-4">
                                <StatusPill status={s.status} />
                              </td>
                              <td className="py-3 pr-4 text-[#a3a3a3]">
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
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#333333] bg-[#262626] px-2.5 py-1 text-[11px] text-[#e6e6e6] hover:border-[#00b8d4]"
                                  >
                                    <Eye className="h-3 w-3" />
                                    View
                                  </button>
                                ) : (
                                  <span className="text-[#5c5c5c]">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>
            )}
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
            className="relative max-h-[90vh] w-full max-w-2xl overflow-auto rounded-[24px] border border-[#333333] bg-[#1c1c1c] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="truncate text-sm font-medium text-white">
                {previewTitle}
              </p>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[#e6e6e6] hover:bg-white/20"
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
