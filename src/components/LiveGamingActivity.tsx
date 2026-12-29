"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  CalendarClock,
  Cpu,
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
    badge: "border-cyan-500/35 bg-cyan-500/12 text-cyan-300",
    dot: "bg-cyan-400",
  },
  offline: {
    label: "Offline",
    badge: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    dot: "bg-rose-400",
  },
  maintenance: {
    label: "Maintenance",
    badge: "border-slate-500/30 bg-slate-500/10 text-slate-300",
    dot: "bg-slate-400",
  },
};

export function LiveGamingActivity() {
  const [data, setData] = useState<LiveActivityResponse | null>(null);
  const [tick, setTick] = useState(0);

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

    // Subscribe to Supabase Realtime when public client is configured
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
      <section className="mb-8 rounded-3xl border border-white/10 bg-[#0f121b]/80 p-5 sm:p-6">
        <div className="flex items-center gap-2 text-sm text-slate-400">
          <Activity className="h-4 w-4 animate-pulse text-emerald-400" />
          Loading live gaming activity...
        </div>
      </section>
    );
  }

  return (
    <section className="mb-8 space-y-5 rounded-3xl border border-white/10 bg-[#0f121b]/90 p-5 shadow-xl shadow-black/40 backdrop-blur sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Activity className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-white">
              LIVE GAMING ACTIVITY
            </h2>
            <p className="text-[11px] text-slate-400">
              Real-time status straight from our gaming PCs — zero fake sessions
            </p>
          </div>
        </div>
        <Link
          href="/book"
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-4 font-display text-xs font-bold uppercase tracking-wide text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110"
        >
          <CalendarClock className="h-4 w-4" />
          Book Your Gaming Time
        </Link>
      </div>

      {/* Summary Counters */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-3.5">
          <p className="text-[11px] text-slate-400">Available Gaming PCs</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-400">
            {data.summary.available_pcs}
            <span className="ml-1 text-sm font-normal text-slate-500">
              / {data.summary.total_pcs}
            </span>
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-3.5">
          <p className="text-[11px] text-slate-400">Total Active Sessions</p>
          <p className="mt-1 font-display text-2xl font-bold text-amber-300">
            {data.summary.total_active_sessions}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-3.5">
          <p className="text-[11px] text-slate-400">Waiting Customers</p>
          <p className="mt-1 font-display text-2xl font-bold text-cyan-300">
            {data.summary.waiting_customers}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-3.5">
          <p className="text-[11px] text-slate-400">Upcoming Bookings</p>
          <p className="mt-1 font-display text-2xl font-bold text-white">
            {data.summary.upcoming_bookings}
          </p>
        </div>
      </div>

      {/* Currently Playing + Live PC Grid */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Who Is Playing */}
        <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
          <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Users className="h-3.5 w-3.5 text-amber-400" />
            Currently Playing
          </h3>

          {data.active_players.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 py-6 text-center">
              <Gamepad2 className="mb-1.5 h-6 w-6 text-slate-600" />
              <p className="text-sm font-medium text-slate-300">
                No active sessions right now
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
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
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3.5 py-2.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-white">
                        Player: <span className="text-amber-200">{p.player_label}</span>
                      </p>
                      <p className="text-slate-400">
                        Game: <span className="text-slate-200">{p.game_name}</span>{" "}
                        • PC: <span className="font-mono text-cyan-300">{p.pc_name}</span>
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-300">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                        Playing
                      </span>
                      <p className="mt-1 flex items-center justify-end gap-1 font-mono text-[11px] text-slate-300">
                        <Timer className="h-3 w-3" />
                        {formatDurationLabel(minsLeft)} left
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Live Gaming PCs */}
        <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
          <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Monitor className="h-3.5 w-3.5 text-emerald-400" />
            Live Gaming PCs
          </h3>

          <div className="space-y-2.5">
            {data.pcs.map((pc) => {
              const st = PC_STATUS_STYLES[pc.status] ?? PC_STATUS_STYLES.offline;
              return (
                <div
                  key={pc.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/70 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-white">
                      {pc.pc_name}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-slate-400">
                      <Cpu className="h-3 w-3 shrink-0 text-slate-500" />
                      {[
                        pc.specifications?.gpu,
                        pc.specifications?.ram,
                        pc.specifications?.display,
                      ]
                        .filter(Boolean)
                        .join(" • ") || "Ready for WebRTC streaming"}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${st.badge}`}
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
          Supabase SQL Editor to enable multi-PC status, advance bookings,
          queue, and Google Login accounts.
        </p>
      )}
    </section>
  );
}
