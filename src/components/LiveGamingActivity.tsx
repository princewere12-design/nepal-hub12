"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  CalendarClock,
  Gamepad2,
  Monitor,
  Timer,
  Users,
} from "lucide-react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import { formatDurationLabel } from "@/lib/format";
import type { GamingPcStatus, LiveActivityResponse } from "@/lib/types";

const PC_STATUS_STYLES: Record<
  GamingPcStatus,
  { label: string; badge: string; dot: string }
> = {
  available: {
    label: "Available",
    badge: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
    dot: "bg-emerald-400",
  },
  playing: {
    label: "Playing",
    badge: "border-amber-500/35 bg-amber-500/12 text-amber-300",
    dot: "bg-amber-400 animate-pulse",
  },
  reserved: {
    label: "Reserved",
    badge: "border-[#00b8d4]/40 bg-[#00b8d4]/15 text-[#8ee8f5]",
    dot: "bg-[#00b8d4]",
  },
  offline: {
    label: "Offline",
    badge: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    dot: "bg-rose-400",
  },
  maintenance: {
    label: "Maintenance",
    badge: "border-[#5c5c5c]/50 bg-[#262626] text-[#d1d1d1]",
    dot: "bg-[#a3a3a3]",
  },
};

export function LiveGamingActivity() {
  const [data, setData] = useState<LiveActivityResponse | null>(null);
  const [tick, setTick] = useState(0);
  const [mobileTab, setMobileTab] = useState<"playing" | "consoles">("playing");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/live-activity", { cache: "no-store" });
      if (!res.ok) return;
      const payload = (await res.json()) as LiveActivityResponse;
      setData(payload);
      setTick(0);
    } catch {
      // Transient fetch error ignored; next poll retries
    }
  }, []);

  useEffect(() => {
    void load();

    const pollId = window.setInterval(() => void load(), 5000);
    const tickId = window.setInterval(() => setTick((t) => t + 1), 1000);

    const sb = getSupabaseBrowser();
    const channel = sb
      ? sb
          .channel("cloudrig-live-activity")
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "gaming_sessions" },
            () => void load()
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "gaming_pcs" },
            () => void load()
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "booking_queue" },
            () => void load()
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "bookings" },
            () => void load()
          )
          .subscribe()
      : null;

    return () => {
      window.clearInterval(pollId);
      window.clearInterval(tickId);
      if (sb && channel) {
        void sb.removeChannel(channel);
      }
    };
  }, [load]);

  if (!data) {
    return (
      <section className="rounded-[20px] border border-[#333333] bg-[#171717] p-5 sm:p-6">
        <div className="flex items-center gap-2 text-sm text-[#a3a3a3]">
          <Activity className="h-4 w-4 animate-pulse text-[#8ee8f5]" />
          Loading live gaming activity...
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-[20px] border border-[#333333] bg-[#171717] p-4 sm:space-y-5 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-[#333333] bg-[#1c1c1c] text-[#8ee8f5]">
            <Activity className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-[17px] font-medium tracking-tight text-white sm:text-[18px]">
              Live gaming activity
            </h2>
            <p className="text-[12px] text-[#a3a3a3]">
              Real-time status straight from our PS5 consoles
            </p>
          </div>
        </div>
        <Link
          href="/book"
          className="brand-btn-primary inline-flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-[10px] px-4 font-display text-[13px] sm:w-auto"
        >
          <CalendarClock className="h-4 w-4" />
          Book your gaming time
        </Link>
      </div>

      {/* Summary Counters */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3 sm:p-3.5">
          <p className="text-[11px] text-[#a3a3a3]">
            <span className="sm:hidden">Available</span>
            <span className="hidden sm:inline">Available Consoles</span>
          </p>
          <p className="tabular mt-1 font-display text-xl font-medium text-emerald-400 sm:text-2xl">
            {data.summary.available_pcs}
            <span className="ml-1 text-xs font-normal text-[#737373] sm:text-sm">
              / {data.summary.total_pcs}
            </span>
          </p>
        </div>
        <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3 sm:p-3.5">
          <p className="text-[11px] text-[#a3a3a3]">
            <span className="sm:hidden">Active</span>
            <span className="hidden sm:inline">Active Sessions</span>
          </p>
          <p className="tabular mt-1 font-display text-xl font-medium text-amber-300 sm:text-2xl">
            {data.summary.total_active_sessions}
          </p>
        </div>
        <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3 sm:p-3.5">
          <p className="text-[11px] text-[#a3a3a3]">
            <span className="sm:hidden">Waiting</span>
            <span className="hidden sm:inline">Waiting Customers</span>
          </p>
          <p className="tabular mt-1 font-display text-xl font-medium text-[#8ee8f5] sm:text-2xl">
            {data.summary.waiting_customers}
          </p>
        </div>
        <div className="rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-3 sm:p-3.5">
          <p className="text-[11px] text-[#a3a3a3]">
            <span className="sm:hidden">Upcoming</span>
            <span className="hidden sm:inline">Upcoming Bookings</span>
          </p>
          <p className="tabular mt-1 font-display text-xl font-medium text-white sm:text-2xl">
            {data.summary.upcoming_bookings}
          </p>
        </div>
      </div>

      {/* Mobile Tab Switcher (shows cleanly on phones; desktop displays both side-by-side) */}
      <div
        role="tablist"
        aria-label="Live status tabs"
        className="grid grid-cols-2 gap-1.5 rounded-[12px] border border-[#333333] bg-[#1c1c1c] p-1 md:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "playing"}
          onClick={() => setMobileTab("playing")}
          className={`flex h-9 items-center justify-center gap-1.5 rounded-[9px] text-[12px] font-medium transition ${
            mobileTab === "playing"
              ? "bg-[#262626] text-white shadow-sm ring-1 ring-[#3a3a3a]"
              : "text-[#a3a3a3]"
          }`}
        >
          <Users className="h-3.5 w-3.5 text-amber-400" />
          <span>Playing</span>
          <span className="tabular rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
            {data.active_players.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "consoles"}
          onClick={() => setMobileTab("consoles")}
          className={`flex h-9 items-center justify-center gap-1.5 rounded-[9px] text-[12px] font-medium transition ${
            mobileTab === "consoles"
              ? "bg-[#262626] text-white shadow-sm ring-1 ring-[#3a3a3a]"
              : "text-[#a3a3a3]"
          }`}
        >
          <Monitor className="h-3.5 w-3.5 text-emerald-400" />
          <span>PS5 Consoles</span>
          <span className="tabular rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
            {data.pcs.length}
          </span>
        </button>
      </div>

      {/* Currently Playing + Live Console Grid */}
      <div className="grid gap-3 md:grid-cols-2 md:gap-4">
        {/* Who Is Playing */}
        <div
          className={`${
            mobileTab === "playing" ? "block" : "hidden"
          } rounded-[14px] border border-[#333333] bg-[#1c1c1c] p-3.5 sm:p-4 md:block`}
        >
          <h3 className="mb-3 flex items-center justify-between gap-2 text-[12px] font-medium uppercase tracking-wider text-[#d1d1d1]">
            <span className="flex items-center gap-2">
              <Users className="h-3.5 w-3.5 text-amber-400" />
              Currently Playing
            </span>
            <span className="tabular rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
              {data.active_players.length} Live
            </span>
          </h3>

          {data.active_players.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[#333333] py-7 text-center px-3">
              <Gamepad2 className="mb-1.5 h-6 w-6 text-[#5c5c5c]" />
              <p className="text-sm font-medium text-[#d1d1d1]">
                No active sessions right now
              </p>
              <p className="mt-0.5 text-xs text-[#a3a3a3]">
                Jump in immediately or reserve your preferred time slot.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {data.active_players.map((p) => {
                const liveRem = Math.max(0, p.remaining_seconds - tick);
                const minsLeft = Math.ceil(liveRem / 60);
                return (
                  <div
                    key={p.id}
                    className="flex flex-col gap-2.5 rounded-[12px] border border-amber-500/25 bg-amber-500/5 p-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2 sm:justify-start">
                        <p className="truncate font-medium text-white">
                          <span className="text-[#a3a3a3]">Player: </span>
                          <span className="text-amber-200">{p.player_label}</span>
                        </p>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300 sm:hidden">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                          Playing
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#a3a3a3]">
                        <span className="rounded-md border border-[#333333] bg-[#262626] px-2 py-0.5 text-[#e6e6e6]">
                          {p.game_name}
                        </span>
                        <span className="rounded-md border border-[#333333] bg-[#262626] px-2 py-0.5 font-mono text-[#8ee8f5]">
                          {p.pc_name}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-amber-500/15 pt-2 sm:block sm:shrink-0 sm:border-t-0 sm:pt-0 sm:text-right">
                      <span className="hidden items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-300 sm:inline-flex">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                        Playing
                      </span>
                      <span className="text-[11px] text-[#a3a3a3] sm:hidden">
                        Time remaining
                      </span>
                      <p className="tabular flex items-center gap-1 font-mono text-[11px] text-[#e6e6e6] sm:mt-1 sm:justify-end">
                        <Timer className="h-3 w-3 text-[#8ee8f5]" />
                        {formatDurationLabel(minsLeft)} left
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Live PS5 Consoles */}
        <div
          className={`${
            mobileTab === "consoles" ? "block" : "hidden"
          } rounded-[14px] border border-[#333333] bg-[#1c1c1c] p-3.5 sm:p-4 md:block`}
        >
          <h3 className="mb-3 flex items-center justify-between gap-2 text-[12px] font-medium uppercase tracking-wider text-[#d1d1d1]">
            <span className="flex items-center gap-2">
              <Monitor className="h-3.5 w-3.5 text-emerald-400" />
              Live PS5 Consoles
            </span>
            <span className="tabular rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
              {data.summary.available_pcs} Free
            </span>
          </h3>

          <div className="space-y-2.5">
            {data.pcs.map((pc) => {
              const st = PC_STATUS_STYLES[pc.status] ?? PC_STATUS_STYLES.offline;
              const specLine =
                [
                  pc.specifications?.gpu,
                  pc.specifications?.ram,
                  pc.specifications?.display,
                ]
                  .filter(Boolean)
                  .join(" • ") || "Ready for instant browser streaming";
              return (
                <div
                  key={pc.id}
                  className="flex flex-col gap-2 rounded-[12px] border border-[#333333] bg-[#262626]/60 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-display text-sm font-medium text-white">
                        {pc.pc_name}
                      </p>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-medium sm:hidden ${st.badge}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
                        {st.label}
                      </span>
                    </div>
                    <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-relaxed text-[#a3a3a3]">
                      <Gamepad2 className="mt-0.5 h-3 w-3 shrink-0 text-[#737373]" />
                      <span className="break-words">{specLine}</span>
                    </p>
                  </div>
                  <span
                    className={`hidden shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium sm:inline-flex ${st.badge}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
                    {st.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {data.migration_required && (
        <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          Admin setup note: run{" "}
          <code className="font-mono">supabase/migration_v2_saas.sql</code> in
          Supabase SQL Editor to enable multi-console status, advance bookings,
          queue, and Google Login accounts.
        </p>
      )}
    </section>
  );
}
