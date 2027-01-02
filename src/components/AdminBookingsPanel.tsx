"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  Eye,
  Loader2,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { formatDateTimeShort, formatNpr } from "@/lib/format";
import type { BookingView, GamingPcRow } from "@/lib/types";

interface AdminBookingApi {
  migration_required: boolean;
  bookings: BookingView[];
  pcs: GamingPcRow[];
  maintenance_blocks: {
    id: string;
    pc_id: string;
    pc_name: string;
    start_time: string;
    end_time: string;
    reason: string;
  }[];
  queue: {
    id: string;
    customer_name: string;
    customer_email: string;
    preferred_pc_name: string;
    duration_minutes: number;
    game_name: string;
    status: string;
    created_at: string;
  }[];
  active_sessions: {
    id: string;
    pc_name: string;
    customer_name: string;
    game_name: string;
    session_end: string;
  }[];
}

const FILTERS = [
  "all",
  "today",
  "tomorrow",
  "week",
  "month",
  "pending",
  "confirmed",
  "cancelled",
  "completed",
] as const;

const STATUS_STYLE: Record<string, string> = {
  pending: "border-amber-500/35 bg-amber-500/12 text-amber-300",
  confirmed: "border-[#00b8d4]/40 bg-[#00b8d4]/15 text-[#8ee8f5]",
  active: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
  completed: "border-[#5c5c5c]/50 bg-[#262626] text-[#d1d1d1]",
  cancelled: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  rejected: "border-rose-500/30 bg-rose-500/10 text-rose-300",
};

export function AdminBookingsPanel({
  onPreviewScreenshot,
}: {
  onPreviewScreenshot: (url: string, title: string) => void;
}) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [data, setData] = useState<AdminBookingApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [busy, setBusy] = useState<string | null>(null);

  const [newPc, setNewPc] = useState({
    pc_name: "",
    cpu: "",
    gpu: "",
    ram: "16 GB DDR4",
    games: "VODKA Game",
    stream_url: "",
  });

  const [maintForm, setMaintForm] = useState({
    pc_id: "",
    start_time: "",
    end_time: "",
    reason: "Scheduled Maintenance",
  });

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/bookings?filter=${filter}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const d = (await res.json()) as AdminBookingApi;
      setData(d);
      if (d.pcs[0] && !maintForm.pc_id) {
        setMaintForm((m) => ({ ...m, pc_id: d.pcs[0].id }));
      }
    } finally {
      setLoading(false);
    }
  }, [filter, maintForm.pc_id]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(poll);
  }, [load]);

  const runAction = async (
    body: Record<string, unknown>,
    okMsg: string,
    key: string
  ) => {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/bookings/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(d.error || "Action failed.");
      setMsg({ type: "ok", text: okMsg });
      await load();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Action failed.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleAddPc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPc.pc_name.trim()) return;
    setBusy("add-pc");
    setMsg(null);
    try {
      const res = await fetch("/api/admin/pcs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          pc_name: newPc.pc_name.trim(),
          cpu: newPc.cpu.trim(),
          gpu: newPc.gpu.trim(),
          ram: newPc.ram.trim(),
          supported_games: newPc.games
            .split(",")
            .map((g) => g.trim())
            .filter(Boolean),
          stream_url: newPc.stream_url.trim(),
          status: "offline",
          is_active: true,
          sort_order: (data?.pcs.length ?? 1) + 1,
        }),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(d.error || "Failed to add console.");
      setNewPc({
        pc_name: "",
        cpu: "",
        gpu: "",
        ram: "16 GB DDR4",
        games: "VODKA Game",
        stream_url: "",
      });
      setMsg({ type: "ok", text: "Console added." });
      await load();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error adding console.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleAddMaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!maintForm.pc_id || !maintForm.start_time || !maintForm.end_time) return;
    setBusy("add-maint");
    setMsg(null);
    try {
      const res = await fetch("/api/admin/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          pc_id: maintForm.pc_id,
          start_time: new Date(maintForm.start_time).toISOString(),
          end_time: new Date(maintForm.end_time).toISOString(),
          reason: maintForm.reason,
        }),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(d.error || "Failed to add block.");
      setMsg({ type: "ok", text: "Maintenance block added." });
      await load();
    } catch (err) {
      setMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Error.",
      });
    } finally {
      setBusy(null);
    }
  };

  if (loading && !data) {
    return (
      <section className="rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-6">
        <div className="flex items-center gap-2 text-sm text-[#a3a3a3]">
          <Loader2 className="h-4 w-4 animate-spin text-[#8ee8f5]" />
          Loading bookings &amp; consoles...
        </div>
      </section>
    );
  }

  if (data?.migration_required) {
    return (
      <section className="rounded-[20px] border border-amber-500/35 bg-amber-500/10 p-6 text-sm text-amber-200">
        <p className="flex items-center gap-2 font-display text-lg font-medium">
          <AlertCircle className="h-5 w-5" />
          Advance Bookings Migration Needed
        </p>
        <p className="mt-1 text-xs text-amber-100/80">
          Run{" "}
          <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono">
            supabase/migration_v2_saas.sql
          </code>{" "}
          in Supabase SQL Editor to enable multi-console management, reservations,
          maintenance blocks, and the waiting queue.
        </p>
      </section>
    );
  }

  const bookings = data?.bookings ?? [];

  return (
    <div className="space-y-5">
      {/* Main Bookings Card */}
      <section className="space-y-4 rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-lg font-medium text-white">
              <CalendarClock className="h-5 w-5 text-[#8ee8f5]" />
              Advance Bookings
            </h2>
            <p className="mt-0.5 text-xs text-[#a3a3a3]">
              Review scheduled reservations, assign consoles, and approve payments.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#333333] bg-[#171717] px-3 text-xs font-medium text-[#d1d1d1] transition hover:border-[#5c5c5c] hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        {msg && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              msg.type === "ok"
                ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-200"
                : "border-rose-500/35 bg-rose-500/12 text-rose-200"
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* Filter Pills (horizontal scroll on mobile) */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`shrink-0 rounded-[9px] border px-3 py-1.5 text-xs font-medium capitalize transition ${
                filter === f
                  ? "border-[#00b8d4] bg-[#00b8d4]/15 text-[#8ee8f5]"
                  : "border-[#333333] bg-[#171717] text-[#a3a3a3] hover:text-white"
              }`}
            >
              {f === "week" ? "This Week" : f === "month" ? "This Month" : f}
            </button>
          ))}
        </div>

        {/* Active v2 Sessions */}
        {(data?.active_sessions.length ?? 0) > 0 && (
          <div className="space-y-2 rounded-[14px] border border-emerald-500/30 bg-emerald-500/5 p-3.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-300">
              Active Reservation Sessions
            </p>
            {data!.active_sessions.map((s) => (
              <div
                key={s.id}
                className="flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="text-[#e6e6e6]">
                  <strong>{s.pc_name}</strong> — {s.customer_name} ({s.game_name})
                  until {formatDateTimeShort(s.session_end)}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void runAction(
                        { action: "extend_session", session_id: s.id, minutes: 15 },
                        "Extended session +15m.",
                        `ext-${s.id}`
                      )
                    }
                    className="rounded-lg border border-[#00b8d4]/40 bg-[#00b8d4]/15 px-2.5 py-1 text-[11px] font-medium text-[#8ee8f5]"
                  >
                    +15m
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void runAction(
                        { action: "stop_session", session_id: s.id },
                        "Session stopped.",
                        `stop-${s.id}`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-500"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    Stop
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {bookings.length === 0 ? (
          <p className="rounded-[14px] border border-dashed border-[#333333] bg-[#171717] py-8 text-center text-xs text-[#a3a3a3]">
            No bookings match the selected filter.
          </p>
        ) : (
          <>
            {/* Mobile Card View (< md) */}
            <div className="space-y-3 md:hidden">
              {bookings.map((b) => (
                <div
                  key={b.id}
                  className="space-y-3 rounded-[14px] border border-[#333333] bg-[#171717] p-3.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono font-medium text-[#8ee8f5]">
                        {b.booking_reference}
                      </p>
                      <p className="mt-0.5 truncate font-medium text-white">
                        {b.customer_name}
                      </p>
                      <p className="text-[11px] text-[#a3a3a3]">
                        {b.customer_phone || b.customer_email}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${
                        STATUS_STYLE[b.booking_status] ?? STATUS_STYLE.completed
                      }`}
                    >
                      {b.booking_status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-[10px] border border-[#2a2a2a] bg-[#1c1c1c] p-2.5 text-[11px]">
                    <div>
                      <p className="text-[#a3a3a3]">Schedule</p>
                      <p className="mt-0.5 text-white">{formatDateTimeShort(b.start_time)}</p>
                      <p className="text-[#a3a3a3]">{b.duration_minutes} mins</p>
                    </div>
                    <div>
                      <p className="text-[#a3a3a3]">Amount</p>
                      <p className="tabular mt-0.5 font-semibold text-white">
                        {formatNpr(b.total_amount)}
                      </p>
                      <p className="uppercase text-[#a3a3a3]">{b.payment_method}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={b.pc_id}
                      onChange={(e) =>
                        void runAction(
                          { action: "assign_pc", booking_id: b.id, pc_id: e.target.value },
                          "Console reassigned.",
                          `pc-${b.id}`
                        )
                      }
                      className="h-8 rounded-lg border border-[#333333] bg-[#262626] px-2 text-[11px] text-white"
                    >
                      {data!.pcs.map((pc) => (
                        <option key={pc.id} value={pc.id}>
                          {pc.pc_name}
                        </option>
                      ))}
                    </select>
                    {b.screenshot_signed_url && (
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewScreenshot(
                            b.screenshot_signed_url!,
                            `${b.booking_reference} — ${b.customer_name}`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#333333] bg-[#262626] px-2.5 py-1.5 text-[11px] text-[#8ee8f5]"
                      >
                        <Eye className="h-3 w-3" />
                        Proof
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {b.booking_status === "pending" && (
                      <>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() =>
                            void runAction(
                              { action: "approve", booking_id: b.id },
                              `Approved ${b.booking_reference}.`,
                              `app-${b.id}`
                            )
                          }
                          className="brand-btn-primary inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-[9px] px-3 text-[11px]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() =>
                            void runAction(
                              { action: "reject", booking_id: b.id },
                              `Rejected ${b.booking_reference}.`,
                              `rej-${b.id}`
                            )
                          }
                          className="inline-flex h-9 items-center justify-center gap-1 rounded-[9px] border border-rose-500/35 bg-rose-500/10 px-3 text-[11px] font-medium text-rose-300"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </>
                    )}
                    {b.booking_status === "confirmed" && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          void runAction(
                            { action: "start_session", booking_id: b.id },
                            `Started session for ${b.booking_reference}!`,
                            `st-${b.id}`
                          )
                        }
                        className="brand-btn-primary inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-[9px] px-3 text-[11px]"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Start
                      </button>
                    )}
                    {["pending", "confirmed"].includes(b.booking_status) && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          void runAction(
                            { action: "cancel", booking_id: b.id },
                            `Cancelled ${b.booking_reference}.`,
                            `can-${b.id}`
                          )
                        }
                        className="h-9 rounded-[9px] border border-[#333333] px-3 text-[11px] text-[#d1d1d1] hover:text-rose-300"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table View (>= md) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#333333] text-[10px] uppercase tracking-wider text-[#a3a3a3]">
                    <th className="pb-2.5 pr-3">Ref / Customer</th>
                    <th className="pb-2.5 pr-3">Console / Game</th>
                    <th className="pb-2.5 pr-3">Schedule</th>
                    <th className="pb-2.5 pr-3">Amount / Pay</th>
                    <th className="pb-2.5 pr-3">Status</th>
                    <th className="pb-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2a2a2a]">
                  {bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 pr-3">
                        <p className="font-mono font-medium text-[#8ee8f5]">
                          {b.booking_reference}
                        </p>
                        <p className="text-white">{b.customer_name}</p>
                        <p className="text-[10px] text-[#a3a3a3]">
                          {b.customer_phone || b.customer_email}
                        </p>
                      </td>
                      <td className="py-3 pr-3">
                        <select
                          value={b.pc_id}
                          onChange={(e) =>
                            void runAction(
                              { action: "assign_pc", booking_id: b.id, pc_id: e.target.value },
                              "Console reassigned.",
                              `pc-${b.id}`
                            )
                          }
                          className="rounded-lg border border-[#333333] bg-[#171717] px-2 py-1 text-[11px] text-white"
                        >
                          {data!.pcs.map((pc) => (
                            <option key={pc.id} value={pc.id}>
                              {pc.pc_name}
                            </option>
                          ))}
                        </select>
                        <p className="mt-0.5 text-[10px] text-[#a3a3a3]">{b.game_name}</p>
                      </td>
                      <td className="py-3 pr-3 text-[#d1d1d1]">
                        <p>{formatDateTimeShort(b.start_time)}</p>
                        <p className="text-[10px] text-[#a3a3a3]">{b.duration_minutes} mins</p>
                      </td>
                      <td className="py-3 pr-3">
                        <p className="tabular font-semibold text-white">
                          {formatNpr(b.total_amount)}
                        </p>
                        <p className="text-[10px] uppercase text-[#a3a3a3]">
                          {b.payment_method} • {b.payment_status.replace("_", " ")}
                        </p>
                        {b.screenshot_signed_url && (
                          <button
                            type="button"
                            onClick={() =>
                              onPreviewScreenshot(
                                b.screenshot_signed_url!,
                                `${b.booking_reference} — ${b.customer_name}`
                              )
                            }
                            className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#8ee8f5] hover:underline"
                          >
                            <Eye className="h-3 w-3" />
                            Proof
                          </button>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${
                            STATUS_STYLE[b.booking_status] ?? STATUS_STYLE.completed
                          }`}
                        >
                          {b.booking_status}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {b.booking_status === "pending" && (
                            <>
                              <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() =>
                                  void runAction(
                                    { action: "approve", booking_id: b.id },
                                    `Approved ${b.booking_reference}.`,
                                    `app-${b.id}`
                                  )
                                }
                                className="brand-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px]"
                              >
                                <Check className="h-3 w-3" />
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() =>
                                  void runAction(
                                    { action: "reject", booking_id: b.id },
                                    `Rejected ${b.booking_reference}.`,
                                    `rej-${b.id}`
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300"
                              >
                                <XCircle className="h-3 w-3" />
                                Reject
                              </button>
                            </>
                          )}
                          {b.booking_status === "confirmed" && (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() =>
                                void runAction(
                                  { action: "start_session", booking_id: b.id },
                                  `Started session for ${b.booking_reference}!`,
                                  `st-${b.id}`
                                )
                              }
                              className="brand-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px]"
                            >
                              <Play className="h-3 w-3" />
                              Start
                            </button>
                          )}
                          {["pending", "confirmed"].includes(b.booking_status) && (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() =>
                                void runAction(
                                  { action: "cancel", booking_id: b.id },
                                  `Cancelled ${b.booking_reference}.`,
                                  `can-${b.id}`
                                )
                              }
                              className="rounded-lg border border-[#333333] px-2 py-1 text-[11px] text-[#d1d1d1] hover:text-rose-300"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Bottom Grid: Queue + Consoles + Maintenance */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Waiting Queue */}
        <div className="space-y-3 rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-5">
          <h3 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-amber-300">
            <Users className="h-3.5 w-3.5" />
            Waiting Queue ({data?.queue.length ?? 0})
          </h3>
          {(data?.queue.length ?? 0) === 0 ? (
            <p className="rounded-xl border border-dashed border-[#333333] py-6 text-center text-xs text-[#a3a3a3]">
              Queue is empty.
            </p>
          ) : (
            data!.queue.map((q, i) => (
              <div
                key={q.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#333333] bg-[#171717] p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-white">
                    #{i + 1} {q.customer_name}
                  </p>
                  <p className="text-[11px] text-[#a3a3a3]">
                    {q.game_name} • {q.duration_minutes}m ({q.status})
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch("/api/admin/queue/assign", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ queue_id: q.id, action: "notify" }),
                      });
                      await load();
                    }}
                    title="Notify ready"
                    className="rounded-lg bg-emerald-500/15 p-1.5 text-emerald-300 hover:bg-emerald-500/25"
                  >
                    <Bell className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch("/api/admin/queue/assign", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ queue_id: q.id, action: "cancel" }),
                      });
                      await load();
                    }}
                    title="Remove from queue"
                    className="rounded-lg bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Add Console */}
        <form
          onSubmit={handleAddPc}
          className="space-y-2.5 rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-5"
        >
          <h3 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-[#8ee8f5]">
            <Monitor className="h-3.5 w-3.5" />
            Consoles ({data?.pcs.length ?? 0})
          </h3>
          <div className="space-y-1.5 text-[11px]">
            {data?.pcs.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg border border-[#2a2a2a] bg-[#171717] px-3 py-1.5"
              >
                <span className="font-medium text-white">{p.pc_name}</span>
                <span className="capitalize text-[#a3a3a3]">{p.status}</span>
              </div>
            ))}
          </div>
          <input
            type="text"
            placeholder="Console Name (e.g. Rig-02)"
            value={newPc.pc_name}
            onChange={(e) => setNewPc((p) => ({ ...p, pc_name: e.target.value }))}
            className="h-9 w-full rounded-lg border border-[#333333] bg-[#171717] px-2.5 text-xs text-white placeholder-[#666666] outline-none focus:border-[#00b8d4]"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              placeholder="Specs / GPU"
              value={newPc.gpu}
              onChange={(e) => setNewPc((p) => ({ ...p, gpu: e.target.value }))}
              className="h-9 rounded-lg border border-[#333333] bg-[#171717] px-2.5 text-xs text-white placeholder-[#666666] outline-none focus:border-[#00b8d4]"
            />
            <input
              type="text"
              placeholder="RAM / Tier"
              value={newPc.ram}
              onChange={(e) => setNewPc((p) => ({ ...p, ram: e.target.value }))}
              className="h-9 rounded-lg border border-[#333333] bg-[#171717] px-2.5 text-xs text-white placeholder-[#666666] outline-none focus:border-[#00b8d4]"
            />
          </div>
          <input
            type="text"
            placeholder="Supported games (comma-separated)"
            value={newPc.games}
            onChange={(e) => setNewPc((p) => ({ ...p, games: e.target.value }))}
            className="h-9 w-full rounded-lg border border-[#333333] bg-[#171717] px-2.5 text-xs text-white placeholder-[#666666] outline-none focus:border-[#00b8d4]"
          />
          <button
            type="submit"
            disabled={busy === "add-pc"}
            className="brand-btn-primary inline-flex h-9 w-full items-center justify-center gap-1 rounded-[9px] text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Console
          </button>
        </form>

        {/* Maintenance Blocks */}
        <form
          onSubmit={handleAddMaint}
          className="space-y-2.5 rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-4 sm:p-5"
        >
          <h3 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-rose-300">
            <ShieldAlert className="h-3.5 w-3.5" />
            Maintenance Blocks
          </h3>
          {data?.maintenance_blocks.map((mb) => (
            <div
              key={mb.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-[#2a2a2a] bg-[#171717] px-2.5 py-1.5 text-[11px]"
            >
              <span className="truncate text-[#d1d1d1]">
                {mb.pc_name}: {mb.reason}
              </span>
              <button
                type="button"
                onClick={async () => {
                  await fetch("/api/admin/maintenance", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "delete", id: mb.id }),
                  });
                  await load();
                }}
                className="text-rose-400 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <select
            value={maintForm.pc_id}
            onChange={(e) =>
              setMaintForm((m) => ({ ...m, pc_id: e.target.value }))
            }
            className="h-9 w-full rounded-lg border border-[#333333] bg-[#171717] px-2.5 text-xs text-white outline-none focus:border-[#00b8d4]"
          >
            {data?.pcs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.pc_name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="datetime-local"
              value={maintForm.start_time}
              onChange={(e) =>
                setMaintForm((m) => ({ ...m, start_time: e.target.value }))
              }
              className="h-9 rounded-lg border border-[#333333] bg-[#171717] px-2 text-[10px] text-white outline-none focus:border-[#00b8d4]"
            />
            <input
              type="datetime-local"
              value={maintForm.end_time}
              onChange={(e) =>
                setMaintForm((m) => ({ ...m, end_time: e.target.value }))
              }
              className="h-9 rounded-lg border border-[#333333] bg-[#171717] px-2 text-[10px] text-white outline-none focus:border-[#00b8d4]"
            />
          </div>
          <input
            type="text"
            value={maintForm.reason}
            onChange={(e) =>
              setMaintForm((m) => ({ ...m, reason: e.target.value }))
            }
            className="h-9 w-full rounded-lg border border-[#333333] bg-[#171717] px-2.5 text-xs text-white outline-none focus:border-[#00b8d4]"
          />
          <button
            type="submit"
            disabled={busy === "add-maint"}
            className="inline-flex h-9 w-full items-center justify-center gap-1 rounded-[9px] bg-rose-600 text-xs font-medium text-white transition hover:bg-rose-500"
          >
            Block Slot
          </button>
        </form>
      </div>
    </div>
  );
}
