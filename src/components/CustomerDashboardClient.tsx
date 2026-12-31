"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Gamepad2,
  HelpCircle,
  Link2,
  Loader2,
  LogOut,
  Maximize2,
  Power,
  Save,
  Shield,
  Timer,
  Users,
  XCircle,
} from "lucide-react";
import { SiteNav } from "./SiteNav";
import { formatCountdown, formatDateTimeShort, formatNpr } from "@/lib/format";
import type {
  BookingSettingsRow,
  BookingView,
  NotificationRow,
  SafeUser,
} from "@/lib/types";

interface LiveSessionView {
  id: string;
  pc_id: string;
  pc_name: string;
  booking_id: string | null;
  game_name: string;
  session_start: string;
  session_end: string;
  session_status: string;
  session_token: string;
  remaining_seconds: number;
  stream_url: string | null;
}

interface DashboardPayload {
  user: SafeUser;
  google_oauth_enabled: boolean;
  live_session: LiveSessionView | null;
  bookings: BookingView[];
  queue: {
    id: string;
    status: string;
    duration_minutes: number;
    game_name: string;
    position: number;
  } | null;
  notifications: NotificationRow[];
  unread_count: number;
  settings: BookingSettingsRow;
}

const BOOKING_BADGE: Record<string, string> = {
  pending: "border-amber-500/35 bg-amber-500/12 text-amber-300",
  confirmed: "border-blue-500/35 bg-blue-500/12 text-blue-300",
  active: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
  completed: "border-slate-500/30 bg-slate-500/10 text-slate-300",
  cancelled: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  rejected: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  expired: "border-slate-600/30 bg-slate-800/50 text-slate-400",
};

export function CustomerDashboardClient() {
  const router = useRouter();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [remaining, setRemaining] = useState(0);
  const [showStream, setShowStream] = useState(false);

  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [showPublicly, setShowPublicly] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login?next=/dashboard");
        return;
      }
      if (!res.ok) return;
      const payload = (await res.json()) as DashboardPayload;
      setData(payload);
      setRemaining(payload.live_session?.remaining_seconds ?? 0);
      setDisplayName((prev) => prev || payload.user.display_name);
      setPhone((prev) => prev || payload.user.phone || "");
      setShowPublicly(payload.user.show_activity_publicly);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(poll);
  }, [load]);

  useEffect(() => {
    if (!data?.live_session) return;
    const tick = window.setInterval(() => {
      setRemaining((r) => (r > 0 ? r - 1 : 0));
    }, 1000);
    return () => window.clearInterval(tick);
  }, [data?.live_session?.id]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    setActionErr(null);
    try {
      const res = await fetch("/api/auth/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: displayName,
          phone,
          show_activity_publicly: showPublicly,
        }),
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(d.error || "Could not update profile.");
      setProfileMsg("Profile & privacy settings saved!");
      await load();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    if (!window.confirm("Cancel this booking and release the time slot?")) return;
    setActionErr(null);
    const res = await fetch(`/api/advance-bookings/${bookingId}/cancel`, {
      method: "POST",
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setActionErr(d.error || "Could not cancel booking.");
      return;
    }
    await load();
  };

  const handleDisconnect = async (sessionId: string) => {
    if (!window.confirm("Disconnect your active gaming session now?")) return;
    await fetch(`/api/gaming-sessions/${sessionId}/disconnect`, {
      method: "POST",
    });
    setShowStream(false);
    await load();
  };

  const handleMarkAllRead = async () => {
    await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mark_all: true }),
    });
    await load();
  };

  if (loading || !data) {
    return (
      <div className="gaming-grid-bg min-h-[100dvh]">
        <SiteNav active="dashboard" />
        <div className="flex h-72 items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
        </div>
      </div>
    );
  }

  const live = data.live_session;

  return (
    <div className="gaming-grid-bg min-h-[100dvh]">
      <SiteNav active="dashboard" />

      {/* Fullscreen Stream Overlay */}
      {showStream && live?.stream_url && remaining > 0 && (
        <div className="fixed inset-0 z-50 bg-black">
          <iframe
            src={live.stream_url}
            title="CloudRig Live Stream"
            allow="autoplay; fullscreen; gamepad; clipboard-read; clipboard-write"
            allowFullScreen
            className="h-full w-full border-0"
          />
          <div className="fixed left-1/2 top-3 flex -translate-x-1/2 items-center gap-3 rounded-full border border-white/15 bg-slate-950/85 px-4 py-1.5 text-xs text-white backdrop-blur">
            <span className="font-mono font-bold text-emerald-300">
              {formatCountdown(remaining)}
            </span>
            <button
              type="button"
              onClick={() => setShowStream(false)}
              className="rounded-lg bg-white/10 px-2.5 py-0.5 font-semibold hover:bg-white/20"
            >
              Exit View
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-6xl space-y-6 px-4 pb-16 pt-6 sm:px-6">
        {/* Welcome Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/10 bg-[#0f121b]/90 p-5">
          <div className="flex items-center gap-3.5">
            {data.user.avatar_url ? (
              <img
                src={data.user.avatar_url}
                alt={data.user.full_name}
                className="h-12 w-12 rounded-2xl border border-emerald-400/30 object-cover"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 font-display text-xl font-bold text-emerald-300">
                {data.user.full_name[0]?.toUpperCase() || "G"}
              </div>
            )}
            <div>
              <h1 className="font-display text-xl font-bold text-white sm:text-2xl">
                {data.user.full_name}
              </h1>
              <p className="text-xs text-slate-400">
                {data.user.email} • Public name:{" "}
                <span className="text-cyan-300">{data.user.display_name}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {data.user.role === "admin" && (
              <Link
                href="/admin"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/12 px-3.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
              >
                <Shield className="h-3.5 w-3.5" />
                Admin Panel
              </Link>
            )}
            <Link
              href="/book"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-400 px-4 text-xs font-bold text-slate-950 hover:brightness-110"
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Book Gaming Time
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </div>

        {actionErr && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{actionErr}</span>
          </div>
        )}

        {/* LIVE GAMING SESSION DASHBOARD */}
        {live && remaining > 0 ? (
          <section className="rounded-3xl border border-emerald-500/40 bg-gradient-to-br from-emerald-950/60 via-[#0f121b] to-cyan-950/40 p-6 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-300">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                  YOUR GAMING SESSION — PLAYING
                </span>
                <h2 className="mt-3 font-display text-2xl font-bold text-white">
                  {live.game_name} • {live.pc_name}
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  Started: {formatDateTimeShort(live.session_start)} • Ends:{" "}
                  {formatDateTimeShort(live.session_end)}
                </p>
              </div>

              <div className="text-left sm:text-right">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Time Remaining
                </p>
                <p className="font-mono text-4xl font-bold tabular-nums text-emerald-300">
                  {formatCountdown(remaining)}
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2.5">
              {live.session_token ? (
                <Link
                  href={`/session/${live.session_token}`}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#00b8d4] px-5 text-sm font-bold text-[#061418] hover:brightness-110"
                >
                  <Maximize2 className="h-4 w-4" />
                  Play Now (Fullscreen)
                </Link>
              ) : live.stream_url ? (
                <button
                  type="button"
                  onClick={() => setShowStream(true)}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#00b8d4] px-5 text-sm font-bold text-[#061418] hover:brightness-110"
                >
                  <Maximize2 className="h-4 w-4" />
                  Fullscreen Gaming
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => handleDisconnect(live.id)}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-500"
              >
                <Power className="h-4 w-4" />
                Disconnect
              </button>
              <Link
                href="/"
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-white hover:bg-white/10"
              >
                <HelpCircle className="h-4 w-4" />
                Support
              </Link>
            </div>
          </section>
        ) : (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/10 bg-[#0f121b]/80 p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/5 text-slate-400">
                <Gamepad2 className="h-5 w-5" />
              </div>
              <div>
                <p className="font-display text-base font-bold text-white">
                  No Active Session Right Now
                </p>
                <p className="text-xs text-slate-400">
                  Play instantly via homepage QR or reserve a time slot ahead.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Link
                href="/"
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
              >
                Play Now
              </Link>
              <Link
                href="/book"
                className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 hover:brightness-110"
              >
                Pre-Book
              </Link>
            </div>
          </section>
        )}

        {/* Queue Status */}
        {data.queue && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-sm">
            <div className="flex items-center gap-2.5 text-amber-100">
              <Users className="h-5 w-5 text-amber-300" />
              <span>
                Queue Position: <strong>#{data.queue.position}</strong> (
                {data.queue.game_name}, {data.queue.duration_minutes} mins —{" "}
                {data.queue.status})
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/queue", { method: "DELETE" });
                await load();
              }}
              className="rounded-lg border border-rose-500/40 px-3 py-1 text-xs text-rose-200 hover:bg-rose-500/15"
            >
              Leave Queue
            </button>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* My Reservations */}
          <section className="space-y-4 rounded-3xl border border-white/10 bg-[#0f121b] p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">
                My Bookings
              </h2>
              <span className="text-xs text-slate-400">
                {data.bookings.length} total
              </span>
            </div>

            {data.bookings.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/10 py-8 text-center text-sm text-slate-500">
                No advance bookings yet.
              </p>
            ) : (
              <div className="space-y-3">
                {data.bookings.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/70 p-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-cyan-300">
                          {b.booking_reference}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                            BOOKING_BADGE[b.booking_status] ??
                            BOOKING_BADGE.completed
                          }`}
                        >
                          {b.booking_status}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Payment: {b.payment_status.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-slate-200">
                        <strong>{b.pc_name}</strong> • {b.game_name} •{" "}
                        {formatDurationLabel(b.duration_minutes)} •{" "}
                        <span className="text-emerald-300">
                          {formatNpr(b.total_amount)}
                        </span>
                      </p>
                      <p className="flex items-center gap-1 text-slate-400">
                        <Timer className="h-3 w-3" />
                        {formatDateTimeShort(b.start_time)} →{" "}
                        {formatDateTimeShort(b.end_time)}
                      </p>
                    </div>

                    {["pending", "confirmed"].includes(b.booking_status) && (
                      <button
                        type="button"
                        onClick={() => handleCancelBooking(b.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Right Column: Notifications + Account & Privacy */}
          <div className="space-y-6 lg:col-span-5">
            {/* Notifications */}
            <section className="rounded-3xl border border-white/10 bg-[#0f121b] p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                  <Bell className="h-4 w-4 text-cyan-400" />
                  Notifications
                  {data.unread_count > 0 && (
                    <span className="rounded-full bg-emerald-400 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                      {data.unread_count}
                    </span>
                  )}
                </h2>
                {data.unread_count > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200"
                  >
                    <Check className="h-3 w-3" />
                    Mark all read
                  </button>
                )}
              </div>

              {data.notifications.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">
                  No notifications yet.
                </p>
              ) : (
                <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                  {data.notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-xl border p-3 text-xs ${
                        n.is_read
                          ? "border-white/5 bg-slate-950/40 text-slate-400"
                          : "border-cyan-500/25 bg-cyan-500/5 text-slate-200"
                      }`}
                    >
                      <p className="font-semibold text-white">{n.title}</p>
                      <p className="mt-0.5 leading-relaxed">{n.message}</p>
                      <p className="mt-1 text-[10px] text-slate-500">
                        {formatDateTimeShort(n.created_at)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Account & Privacy */}
            <form
              onSubmit={handleSaveProfile}
              className="space-y-3.5 rounded-3xl border border-white/10 bg-[#0f121b] p-5"
            >
              <h2 className="font-display text-base font-bold text-white">
                Privacy & Account
              </h2>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Public Display Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="h-10 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3 text-sm text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="98XXXXXXXX"
                  className="h-10 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3 text-sm text-white"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/60 p-3 text-xs">
                <span className="flex items-center gap-2 text-slate-200">
                  {showPublicly ? (
                    <Eye className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <EyeOff className="h-4 w-4 text-slate-400" />
                  )}
                  Show my gaming activity publicly
                </span>
                <input
                  type="checkbox"
                  checked={showPublicly}
                  onChange={(e) => setShowPublicly(e.target.checked)}
                  className="h-4 w-4 accent-emerald-400"
                />
              </label>

              {!data.user.google_linked && (
                <a
                  href="/api/auth/google?mode=link&next=/dashboard"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-white hover:bg-white/10"
                >
                  <Link2 className="h-3.5 w-3.5 text-cyan-400" />
                  Link Google Account
                  {!data.google_oauth_enabled && " (setup required)"}
                </a>
              )}

              {data.user.google_linked && (
                <p className="flex items-center gap-1.5 text-xs text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Google account linked
                </p>
              )}

              {profileMsg && (
                <p className="text-xs text-emerald-300">{profileMsg}</p>
              )}

              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-400 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                Save Preferences
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}

// Re-export helper so formatDurationLabel is easy to inspect
function formatDurationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} mins`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} hr${h === 1 ? "" : "s"}` : `${h}h ${m}m`;
}
