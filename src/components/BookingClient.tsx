"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Gamepad2,
  ImagePlus,
  Loader2,
  LogIn,
  Monitor,
  QrCode,
  Timer,
  Users,
  X,
} from "lucide-react";
import { SiteNav } from "./SiteNav";
import { formatDurationLabel, formatNpr } from "@/lib/format";
import type {
  CalendarSlotItem,
  GamingPcRow,
  PackageRow,
  PaymentMethod,
  SafeUser,
} from "@/lib/types";

interface CalendarDaySummary {
  date: string;
  available_count: number;
  booked_count: number;
  pending_count: number;
  mine_count: number;
  slots?: CalendarSlotItem[];
}

interface CalendarApiResponse {
  migration_required: boolean;
  date: string;
  mode: "day" | "week" | "month";
  duration_minutes: number;
  settings: {
    open_hour: number;
    close_hour: number;
    slot_interval_minutes: number;
    pending_expiry_minutes: number;
    cancellation_cutoff_minutes: number;
    hourly_rate_npr: number;
  };
  pcs: GamingPcRow[];
  packages: PackageRow[];
  slots: CalendarSlotItem[];
  days: Record<string, CalendarDaySummary>;
  error?: string;
}

interface QueueState {
  migration_required: boolean;
  total_waiting: number;
  my_entry: {
    id: string;
    status: string;
    duration_minutes: number;
    game_name: string;
  } | null;
  my_position: number | null;
  estimated_wait_minutes: number | null;
}

const SLOT_STYLE: Record<CalendarSlotItem["state"], string> = {
  available:
    "border-emerald-500/40 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/25",
  booked:
    "border-rose-500/35 bg-rose-500/12 text-rose-300 cursor-not-allowed opacity-85",
  mine: "border-blue-500/45 bg-blue-500/18 text-blue-200 cursor-default",
  pending:
    "border-amber-500/40 bg-amber-500/15 text-amber-200 cursor-not-allowed",
  unavailable:
    "border-slate-700 bg-slate-900/60 text-slate-500 cursor-not-allowed opacity-60",
};

function getNepalToday(): string {
  const shifted = new Date(Date.now() + (5 * 60 + 45) * 60000);
  return shifted.toISOString().slice(0, 10);
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function formatDayShort(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function BookingClient({
  initialUser,
  qrImageUrl,
}: {
  initialUser: SafeUser | null;
  qrImageUrl: string;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<"wizard" | "calendar">("wizard");
  const [step, setStep] = useState<number>(1);

  const today = useMemo(() => getNepalToday(), []);
  const tomorrow = useMemo(() => addDays(today, 1), [today]);

  // Booking selections
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [customDuration, setCustomDuration] = useState<number>(90);
  const [useCustomDuration, setUseCustomDuration] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<CalendarSlotItem | null>(null);
  const [selectedPcId, setSelectedPcId] = useState<string>("");
  const [selectedGame, setSelectedGame] = useState<string>("VODKA Game");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("esewa");
  const [transactionId, setTransactionId] = useState("");
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");

  // Calendar view state
  const [calendarMode, setCalendarMode] = useState<"day" | "week" | "month">("day");
  const [calendarData, setCalendarData] = useState<CalendarApiResponse | null>(null);
  const [loadingCal, setLoadingCal] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState(false);

  // Queue state
  const [queueState, setQueueState] = useState<QueueState | null>(null);
  const [queueBusy, setQueueBusy] = useState(false);

  // Submit state
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedRef, setConfirmedRef] = useState<string | null>(null);

  const effectiveDuration = useCustomDuration
    ? Math.max(15, Math.min(720, Number(customDuration) || 60))
    : durationMinutes;

  const fetchCalendar = useCallback(async () => {
    setLoadingCal(true);
    try {
      const mode = tab === "calendar" ? calendarMode : "day";
      const url = `/api/calendar?date=${selectedDate}&duration=${effectiveDuration}&mode=${mode}`;
      const res = await fetch(url, { cache: "no-store" });
      const data = (await res.json()) as CalendarApiResponse;
      if (data.migration_required) {
        setMigrationRequired(true);
        setCalendarData(null);
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || "Unable to load schedule.");
      }
      setMigrationRequired(false);
      setCalendarData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load schedule.");
    } finally {
      setLoadingCal(false);
    }
  }, [selectedDate, effectiveDuration, tab, calendarMode]);

  const fetchQueue = useCallback(async () => {
    try {
      const res = await fetch("/api/queue", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as QueueState;
      setQueueState(data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void fetchCalendar();
    void fetchQueue();
    const poll = window.setInterval(() => {
      void fetchQueue();
    }, 10000);
    return () => window.clearInterval(poll);
  }, [fetchCalendar, fetchQueue]);

  // Price calculation matching server formula
  const estimatedPrice = useMemo(() => {
    const pkgs = calendarData?.packages ?? [];
    const exact = pkgs.find((p) => p.duration_minutes === effectiveDuration);
    if (exact) return { amount: exact.price_npr, label: exact.name };
    const rate = calendarData?.settings?.hourly_rate_npr ?? 90;
    const computed = Math.max(
      10,
      Math.round(((effectiveDuration / 60) * rate) / 5) * 5
    );
    return { amount: computed, label: `Custom (${effectiveDuration} Mins)` };
  }, [calendarData, effectiveDuration]);

  const allPcsBusyNow = useMemo(() => {
    const pcs = calendarData?.pcs ?? [];
    return pcs.length > 0 && pcs.every((p) => p.status !== "available");
  }, [calendarData]);

  const compatiblePcsForSlot = useMemo(() => {
    if (!calendarData) return [];
    if (!selectedSlot) return calendarData.pcs;
    return calendarData.pcs.filter((pc) =>
      selectedSlot.available_pc_ids.includes(pc.id)
    );
  }, [calendarData, selectedSlot]);

  const selectedPc =
    calendarData?.pcs.find((p) => p.id === selectedPcId) ?? null;

  const handleJoinQueue = async () => {
    if (!initialUser) {
      router.push("/login?next=/book");
      return;
    }
    setQueueBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          duration_minutes: effectiveDuration,
          game_name: selectedGame,
        }),
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(d.error || "Could not join queue.");
      await fetchQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Queue error.");
    } finally {
      setQueueBusy(false);
    }
  };

  const handleCancelQueue = async () => {
    setQueueBusy(true);
    try {
      await fetch("/api/queue", { method: "DELETE" });
      await fetchQueue();
    } finally {
      setQueueBusy(false);
    }
  };

  const handleSubmitBooking = async () => {
    if (!initialUser) {
      router.push("/login?next=/book");
      return;
    }
    if (!selectedSlot || !selectedPcId) {
      setError("Please select a time slot and gaming PC.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("pc_id", selectedPcId);
      fd.append("start_time", selectedSlot.start_time);
      fd.append("duration_minutes", String(effectiveDuration));
      fd.append("game_name", selectedGame);
      fd.append("payment_method", paymentMethod);
      if (transactionId.trim()) fd.append("transaction_id", transactionId.trim());
      if (notes.trim()) fd.append("notes", notes.trim());
      if (screenshotFile) fd.append("screenshot", screenshotFile);

      const res = await fetch("/api/advance-bookings", {
        method: "POST",
        body: fd,
      });
      const payload = (await res.json()) as {
        error?: string;
        booking?: { booking_reference: string };
      };
      if (!res.ok || !payload.booking) {
        throw new Error(payload.error || "Booking failed.");
      }

      setConfirmedRef(payload.booking.booking_reference);
      await fetchCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete booking.");
    } finally {
      setSubmitting(false);
    }
  };

  const shiftCalendarDate = (dir: number) => {
    if (calendarMode === "day") setSelectedDate((d) => addDays(d, dir));
    else if (calendarMode === "week") setSelectedDate((d) => addDays(d, dir * 7));
    else {
      const [y, m] = selectedDate.split("-").map(Number);
      const moved = new Date(Date.UTC(y, m - 1 + dir, 1));
      setSelectedDate(moved.toISOString().slice(0, 10));
    }
  };

  return (
    <div className="gaming-grid-bg min-h-[100dvh]">
      <SiteNav active="book" />

      <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        {/* Hero */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              BOOK YOUR GAMING TIME
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Reserve your PS5 console in advance — live NPT (Asia/Kathmandu)
              schedule with double-booking protection.
            </p>
          </div>

          <div className="flex rounded-xl border border-white/10 bg-slate-950/70 p-1">
            <button
              type="button"
              onClick={() => setTab("wizard")}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                tab === "wizard"
                  ? "bg-emerald-400 text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              6-Step Booking
            </button>
            <button
              type="button"
              onClick={() => setTab("calendar")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                tab === "calendar"
                  ? "bg-emerald-400 text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Smart Calendar
            </button>
          </div>
        </div>

        {/* Auth Prompt */}
        {!initialUser && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-500/30 bg-cyan-500/10 p-4 text-sm text-cyan-100">
            <div className="flex items-center gap-2.5">
              <LogIn className="h-4 w-4 shrink-0 text-cyan-300" />
              <span>
                You can browse real-time availability now. Sign in with Google or
                email to confirm your booking.
              </span>
            </div>
            <Link
              href="/login?next=/book"
              className="rounded-xl bg-cyan-400 px-4 py-2 text-xs font-bold text-slate-950 transition hover:brightness-110"
            >
              Continue with Google / Sign In
            </Link>
          </div>
        )}

        {/* Migration Notice */}
        {migrationRequired && (
          <div className="mb-6 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-5 text-sm text-amber-200">
            <p className="font-semibold">Database Migration Required</p>
            <p className="mt-1 text-xs text-amber-100/80">
              Run <code className="font-mono">supabase/migration_v2_saas.sql</code>{" "}
              in your Supabase SQL Editor to activate advance bookings, smart
              calendar, PCs, and queue tables.
            </p>
          </div>
        )}

        {/* Waiting Queue Banner when all PCs busy now */}
        {!migrationRequired && (allPcsBusyNow || queueState?.my_entry) && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4">
            <div className="flex items-start gap-3">
              <Users className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <p className="text-sm font-semibold text-amber-100">
                  {queueState?.my_entry
                    ? `You're #${queueState.my_position} in the Waiting Queue`
                    : "All PS5 consoles are currently busy."}
                </p>
                <p className="mt-0.5 text-xs text-amber-200/80">
                  {queueState?.my_entry
                    ? queueState.my_entry.status === "notified"
                      ? "A PS5 console is ready for you! Reserve a slot now."
                      : `${queueState.total_waiting} waiting${
                          queueState.estimated_wait_minutes
                            ? ` • Est. wait ~${queueState.estimated_wait_minutes} min`
                            : ""
                        }`
                    : "Join the waiting queue to get notified when a PS5 opens up, or pre-book a future time slot below."}
                </p>
              </div>
            </div>
            {queueState?.my_entry ? (
              <button
                type="button"
                disabled={queueBusy}
                onClick={handleCancelQueue}
                className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
              >
                Cancel Queue Request
              </button>
            ) : (
              <button
                type="button"
                disabled={queueBusy}
                onClick={handleJoinQueue}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
              >
                {queueBusy ? "Joining..." : "Join Waiting Queue"}
              </button>
            )}
          </div>
        )}

        {/* Confirmation Screen */}
        {confirmedRef ? (
          <div className="rounded-3xl border border-emerald-500/35 bg-[#0f121b] p-8 text-center shadow-2xl">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 className="h-9 w-9" />
            </div>
            <h2 className="mt-4 font-display text-2xl font-bold text-white">
              Booking Request Received!
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Reference:{" "}
              <code className="rounded bg-white/10 px-2 py-1 font-mono text-emerald-300">
                {confirmedRef}
              </code>
            </p>
            <p className="mx-auto mt-2 max-w-md text-xs text-slate-400">
              Your booking status is <strong>Pending</strong> until admin verifies
              your payment. We&apos;ll notify you immediately once confirmed and
              again 15 minutes before your start time.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/dashboard"
                className="rounded-xl bg-emerald-400 px-5 py-3 text-sm font-bold text-slate-950 hover:brightness-110"
              >
                Open My Dashboard
              </Link>
              <button
                type="button"
                onClick={() => {
                  setConfirmedRef(null);
                  setStep(1);
                  setSelectedSlot(null);
                  setTransactionId("");
                  setScreenshotFile(null);
                }}
                className="rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-medium text-white hover:bg-white/10"
              >
                Book Another Slot
              </button>
            </div>
          </div>
        ) : tab === "calendar" ? (
          /* SMART BOOKING CALENDAR */
          <section className="space-y-4 rounded-3xl border border-white/10 bg-[#0f121b]/90 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftCalendarDate(-1)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[140px] text-center font-display text-sm font-bold text-white">
                  {calendarMode === "month"
                    ? selectedDate.slice(0, 7)
                    : formatDayShort(selectedDate)}
                </span>
                <button
                  type="button"
                  onClick={() => shiftCalendarDate(1)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex gap-1 rounded-xl border border-white/10 bg-slate-950/70 p-1">
                {(["day", "week", "month"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCalendarMode(m)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                      calendarMode === m
                        ? "bg-cyan-400 text-slate-950"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Color Legend */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                Fully Booked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-400" />
                My Reservation
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                Pending Confirmation
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-500" />
                Unavailable
              </span>
            </div>

            {loadingCal ? (
              <div className="flex h-48 items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
              </div>
            ) : calendarMode === "day" ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                {(calendarData?.slots ?? []).map((slot) => (
                  <button
                    key={slot.start_time}
                    type="button"
                    disabled={slot.state !== "available"}
                    onClick={() => {
                      setSelectedSlot(slot);
                      setSelectedPcId(slot.available_pc_ids[0] ?? "");
                      setTab("wizard");
                      setStep(4);
                    }}
                    className={`rounded-xl border px-3 py-3 text-left text-xs transition ${SLOT_STYLE[slot.state]}`}
                  >
                    <p className="font-mono font-bold">{slot.label}</p>
                    <p className="mt-0.5 text-[10px] capitalize opacity-90">
                      {slot.state === "mine"
                        ? `Mine (${slot.booking_reference ?? ""})`
                        : slot.state === "booked"
                        ? "Fully Booked"
                        : slot.state === "pending"
                        ? "Pending"
                        : slot.state === "available"
                        ? `${slot.available_pc_ids.length} PC free`
                        : "Unavailable"}
                    </p>
                  </button>
                ))}
              </div>
            ) : (
              <div
                className={`grid gap-2 ${
                  calendarMode === "week"
                    ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
                    : "grid-cols-2 sm:grid-cols-4 md:grid-cols-7"
                }`}
              >
                {Object.values(calendarData?.days ?? {}).map((day) => {
                  const hasMine = day.mine_count > 0;
                  const hasFree = day.available_count > 0;
                  const badge = hasMine
                    ? "border-blue-500/40 bg-blue-500/12"
                    : hasFree
                    ? "border-emerald-500/30 bg-emerald-500/8"
                    : day.booked_count > 0
                    ? "border-rose-500/30 bg-rose-500/10"
                    : "border-white/10 bg-slate-900/50";
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => {
                        setSelectedDate(day.date);
                        setCalendarMode("day");
                      }}
                      className={`rounded-xl border p-3 text-left transition hover:brightness-125 ${badge}`}
                    >
                      <p className="font-display text-xs font-bold text-white">
                        {formatDayShort(day.date)}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                        <span className="text-emerald-300">
                          {day.available_count} free
                        </span>
                        {day.booked_count > 0 && (
                          <span className="text-rose-300">
                            {day.booked_count} booked
                          </span>
                        )}
                        {day.pending_count > 0 && (
                          <span className="text-amber-300">
                            {day.pending_count} pending
                          </span>
                        )}
                        {day.mine_count > 0 && (
                          <span className="text-blue-300">
                            {day.mine_count} mine
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          /* 6-STEP BOOKING WIZARD */
          <section className="rounded-3xl border border-white/10 bg-[#0f121b]/95 p-5 shadow-2xl sm:p-6">
            {/* Step Progress Pills */}
            <div className="mb-6 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              {[
                "1. Date",
                "2. Time",
                "3. Duration",
                "4. PC",
                "5. Confirm",
                "6. Pay",
              ].map((label, idx) => {
                const n = idx + 1;
                const active = step === n;
                const done = step > n;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      if (n < step) setStep(n);
                    }}
                    className={`rounded-xl border px-2 py-2 text-center text-[11px] font-semibold transition ${
                      active
                        ? "border-emerald-400 bg-emerald-500/15 text-emerald-300"
                        : done
                        ? "border-emerald-500/25 bg-emerald-500/5 text-emerald-400"
                        : "border-white/10 bg-slate-950/60 text-slate-500"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {error && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            {/* STEP 1: SELECT DATE */}
            {step === 1 && (
              <div className="space-y-4">
                <h2 className="font-display text-lg font-bold text-white">
                  Step 1: Select Date
                </h2>
                <div className="grid gap-3 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(today);
                      setSelectedSlot(null);
                    }}
                    className={`rounded-2xl border p-4 text-left transition ${
                      selectedDate === today
                        ? "border-emerald-400 bg-emerald-500/12"
                        : "border-white/10 bg-slate-950/60 hover:border-white/25"
                    }`}
                  >
                    <p className="font-display text-base font-bold text-white">
                      Today
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {formatDayShort(today)}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(tomorrow);
                      setSelectedSlot(null);
                    }}
                    className={`rounded-2xl border p-4 text-left transition ${
                      selectedDate === tomorrow
                        ? "border-emerald-400 bg-emerald-500/12"
                        : "border-white/10 bg-slate-950/60 hover:border-white/25"
                    }`}
                  >
                    <p className="font-display text-base font-bold text-white">
                      Tomorrow
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {formatDayShort(tomorrow)}
                    </p>
                  </button>
                  <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
                    <label className="block text-xs font-medium text-slate-400">
                      Pick Future Date
                    </label>
                    <input
                      type="date"
                      min={today}
                      value={selectedDate}
                      onChange={(e) => {
                        setSelectedDate(e.target.value);
                        setSelectedSlot(null);
                      }}
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-sm text-white"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="h-11 rounded-xl bg-emerald-400 px-6 text-sm font-bold text-slate-950 hover:brightness-110"
                  >
                    Next: Select Time →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: SELECT TIME */}
            {step === 2 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-white">
                    Step 2: Select Gaming Time ({formatDayShort(selectedDate)})
                  </h2>
                  <span className="text-xs text-slate-400">
                    Nepal Time (UTC+05:45)
                  </span>
                </div>

                {loadingCal ? (
                  <div className="flex h-36 items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                    {(calendarData?.slots ?? []).map((slot) => {
                      const active = selectedSlot?.start_time === slot.start_time;
                      return (
                        <button
                          key={slot.start_time}
                          type="button"
                          disabled={slot.state !== "available"}
                          onClick={() => {
                            setSelectedSlot(slot);
                            setSelectedPcId(slot.available_pc_ids[0] ?? "");
                          }}
                          className={`rounded-xl border px-3 py-3 text-left text-xs transition ${
                            active
                              ? "border-cyan-300 bg-cyan-500/20 text-white ring-2 ring-cyan-400/40"
                              : SLOT_STYLE[slot.state]
                          }`}
                        >
                          <p className="font-mono font-bold">{slot.label}</p>
                          <p className="mt-0.5 text-[10px]">
                            {slot.state === "available"
                              ? `Available (${slot.available_pc_ids.length} PC)`
                              : slot.state === "booked"
                              ? "Booked"
                              : slot.state === "pending"
                              ? "Pending"
                              : slot.state === "mine"
                              ? "Your Booking"
                              : "Unavailable"}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="h-11 rounded-xl border border-white/15 bg-white/5 px-5 text-sm text-white hover:bg-white/10"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    disabled={!selectedSlot}
                    onClick={() => setStep(3)}
                    className="h-11 rounded-xl bg-emerald-400 px-6 text-sm font-bold text-slate-950 hover:brightness-110 disabled:opacity-40"
                  >
                    Next: Duration →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: SELECT DURATION */}
            {step === 3 && (
              <div className="space-y-4">
                <h2 className="font-display text-lg font-bold text-white">
                  Step 3: Select Gaming Duration
                </h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[30, 60, 120, 180].map((mins) => {
                    const active = !useCustomDuration && durationMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => {
                          setUseCustomDuration(false);
                          setDurationMinutes(mins);
                        }}
                        className={`rounded-2xl border p-4 text-left transition ${
                          active
                            ? "border-emerald-400 bg-emerald-500/12"
                            : "border-white/10 bg-slate-950/60 hover:border-white/25"
                        }`}
                      >
                        <Clock className="mb-1.5 h-4 w-4 text-emerald-400" />
                        <p className="font-display text-base font-bold text-white">
                          {formatDurationLabel(mins)}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-300">
                    <input
                      type="checkbox"
                      checked={useCustomDuration}
                      onChange={(e) => setUseCustomDuration(e.target.checked)}
                      className="h-4 w-4 accent-emerald-400"
                    />
                    Custom Duration (minutes)
                  </label>
                  {useCustomDuration && (
                    <input
                      type="number"
                      min={15}
                      max={720}
                      step={15}
                      value={customDuration}
                      onChange={(e) => setCustomDuration(Number(e.target.value))}
                      className="mt-2 h-10 w-36 rounded-lg border border-white/15 bg-slate-900 px-3 text-sm text-white"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm">
                  <span className="text-emerald-200">{estimatedPrice.label}</span>
                  <span className="font-display text-xl font-bold text-emerald-300">
                    {formatNpr(estimatedPrice.amount)}
                  </span>
                </div>

                <div className="flex justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="h-11 rounded-xl border border-white/15 bg-white/5 px-5 text-sm text-white hover:bg-white/10"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className="h-11 rounded-xl bg-emerald-400 px-6 text-sm font-bold text-slate-950 hover:brightness-110"
                  >
                    Next: Select PC →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 4: SELECT GAMING PC */}
            {step === 4 && (
              <div className="space-y-4">
                <h2 className="font-display text-lg font-bold text-white">
                  Step 4: Select PS5 Console
                </h2>
                {compatiblePcsForSlot.length === 0 ? (
                  <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
                    No PCs are free for that exact slot and duration. Go back to
                    pick another time or shorter duration.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {compatiblePcsForSlot.map((pc) => {
                      const active = selectedPcId === pc.id;
                      return (
                        <button
                          key={pc.id}
                          type="button"
                          onClick={() => {
                            setSelectedPcId(pc.id);
                            if (pc.supported_games?.[0]) {
                              setSelectedGame(pc.supported_games[0]);
                            }
                          }}
                          className={`rounded-2xl border p-4 text-left transition ${
                            active
                              ? "border-emerald-400 bg-emerald-500/12"
                              : "border-white/10 bg-slate-950/60 hover:border-white/25"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <p className="flex items-center gap-2 font-display text-base font-bold text-white">
                              <Monitor className="h-4 w-4 text-emerald-400" />
                              {pc.pc_name}
                            </p>
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              Free for slot
                            </span>
                          </div>
                          <div className="mt-2 space-y-1 text-xs text-slate-400">
                            <p className="flex items-center gap-1.5">
                              <Cpu className="h-3.5 w-3.5" />
                              GPU: {pc.specifications?.gpu || "Gaming GPU"} • RAM:{" "}
                              {pc.specifications?.ram || "16 GB+"}
                            </p>
                            <p>
                              Games:{" "}
                              <span className="text-slate-200">
                                {(pc.supported_games ?? []).join(", ") || "VODKA Game"}
                              </span>
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedPc && (selectedPc.supported_games?.length ?? 0) > 0 && (
                  <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Select Game to Play
                    </label>
                    <select
                      value={selectedGame}
                      onChange={(e) => setSelectedGame(e.target.value)}
                      className="h-10 w-full rounded-lg border border-white/15 bg-slate-900 px-3 text-sm text-white sm:w-72"
                    >
                      {selectedPc.supported_games.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="h-11 rounded-xl border border-white/15 bg-white/5 px-5 text-sm text-white hover:bg-white/10"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    disabled={!selectedPcId}
                    onClick={() => setStep(5)}
                    className="h-11 rounded-xl bg-emerald-400 px-6 text-sm font-bold text-slate-950 hover:brightness-110 disabled:opacity-40"
                  >
                    Next: Confirm →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 5: CONFIRM SUMMARY */}
            {step === 5 && (
              <div className="space-y-4">
                <h2 className="font-display text-lg font-bold text-white">
                  Step 5: Confirm Booking Details
                </h2>
                <div className="space-y-2.5 rounded-2xl border border-white/10 bg-slate-950/70 p-5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Customer Name</span>
                    <span className="font-semibold text-white">
                      {initialUser?.full_name ?? "Sign in required"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Selected Date</span>
                    <span className="text-white">
                      {formatDayShort(selectedDate)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Start Time</span>
                    <span className="font-mono text-cyan-300">
                      {selectedSlot?.label ?? "—"} NPT
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Duration</span>
                    <span className="text-white">
                      {formatDurationLabel(effectiveDuration)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Selected PS5 Console</span>
                    <span className="font-semibold text-emerald-300">
                      {selectedPc?.pc_name ?? "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Game</span>
                    <span className="text-white">{selectedGame}</span>
                  </div>
                  <div className="flex justify-between border-t border-white/10 pt-3">
                    <span className="font-semibold text-slate-200">
                      Total Price
                    </span>
                    <span className="font-display text-2xl font-bold text-emerald-400">
                      {formatNpr(estimatedPrice.amount)}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    Optional Notes for Admin
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Bringing my controller / any request"
                    className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 text-sm text-white"
                  />
                </div>

                <div className="flex justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className="h-11 rounded-xl border border-white/15 bg-white/5 px-5 text-sm text-white hover:bg-white/10"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(6)}
                    className="h-11 rounded-xl bg-emerald-400 px-6 text-sm font-bold text-slate-950 hover:brightness-110"
                  >
                    Proceed to Payment →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 6: PAYMENT */}
            {step === 6 && (
              <div className="space-y-4">
                <h2 className="font-display text-lg font-bold text-white">
                  Step 6: Pay ({formatNpr(estimatedPrice.amount)})
                </h2>

                <div className="grid grid-cols-3 gap-2.5">
                  {(["esewa", "fonepay", "khalti"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMethod(m)}
                      className={`h-12 rounded-xl border text-sm font-bold uppercase tracking-wide transition ${
                        paymentMethod === m
                          ? "border-emerald-400 bg-emerald-500/15 text-emerald-300"
                          : "border-white/10 bg-slate-950/60 text-slate-400 hover:text-white"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-slate-950/70 p-4 text-center">
                    <div className="rounded-xl bg-white p-2">
                      <img
                        src={qrImageUrl || "/qr.jpg"}
                        alt="Payment QR"
                        className="h-44 w-44 object-contain"
                      />
                    </div>
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-400">
                      <QrCode className="h-3.5 w-3.5 text-emerald-400" />
                      Scan & pay {formatNpr(estimatedPrice.amount)} via{" "}
                      {paymentMethod.toUpperCase()}
                    </p>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Transaction ID / Reference Code
                      </label>
                      <input
                        type="text"
                        value={transactionId}
                        onChange={(e) => setTransactionId(e.target.value)}
                        placeholder="e.g. 0009X8Y7Z (leave blank to pay shortly)"
                        className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3 font-mono text-sm text-white"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Payment Screenshot (optional)
                      </label>
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) =>
                          setScreenshotFile(e.target.files?.[0] ?? null)
                        }
                      />
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-slate-950/60 text-xs text-slate-300 hover:border-emerald-400/50"
                      >
                        {screenshotFile ? (
                          <>
                            <span className="max-w-[180px] truncate text-emerald-300">
                              {screenshotFile.name}
                            </span>
                            <X
                              className="h-3.5 w-3.5 text-rose-400"
                              onClick={(e) => {
                                e.stopPropagation();
                                setScreenshotFile(null);
                              }}
                            />
                          </>
                        ) : (
                          <>
                            <ImagePlus className="h-4 w-4 text-emerald-400" />
                            Upload screenshot (PNG/JPG/WebP)
                          </>
                        )}
                      </button>
                    </div>

                    <p className="flex items-center gap-1.5 text-[11px] text-amber-200/90">
                      <Timer className="h-3.5 w-3.5 shrink-0" />
                      Slot is held as Pending until admin verifies payment.
                    </p>
                  </div>
                </div>

                <div className="flex justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(5)}
                    className="h-11 rounded-xl border border-white/15 bg-white/5 px-5 text-sm text-white hover:bg-white/10"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmitBooking}
                    className="inline-flex h-12 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-6 font-display text-sm font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Gamepad2 className="h-4 w-4" />
                    )}
                    Submit Booking Request
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
