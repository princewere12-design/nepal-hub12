import type { SupabaseClient } from "@supabase/supabase-js";
import type { BookingSettingsRow, GamingPcRow, PackageRow } from "./types";
import { getSystemConfig, isPcOnline, syncExpiredSessions } from "./session-utils";
import { createNotification } from "./notifications";

export const NEPAL_OFFSET_MINUTES = 5 * 60 + 45; // UTC+05:45 (Asia/Kathmandu)
export const NEPAL_OFFSET_MS = NEPAL_OFFSET_MINUTES * 60 * 1000;

export const DEFAULT_BOOKING_SETTINGS: BookingSettingsRow = {
  id: 1,
  open_hour: 9,
  close_hour: 23,
  slot_interval_minutes: 30,
  pending_expiry_minutes: 30,
  cancellation_cutoff_minutes: 60,
  hourly_rate_npr: 90,
  timezone: "Asia/Kathmandu",
};

export function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: string }).code;
  const msg = (err as { message?: string }).message ?? "";
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("Could not find the table")
  );
}

/** Converts YYYY-MM-DD + hour:minute in Nepal Time (UTC+05:45) to UTC Date */
export function nepalLocalToUtc(dateStr: string, hour: number, minute: number): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcMs = Date.UTC(y, m - 1, d, hour, minute, 0, 0) - NEPAL_OFFSET_MS;
  return new Date(utcMs);
}

/** Returns current date string YYYY-MM-DD in Nepal Time (UTC+05:45) */
export function getNepalTodayDateStr(nowMs: number = Date.now()): string {
  const shifted = new Date(nowMs + NEPAL_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatNepalTimeLabel(isoOrDate: string | Date): string {
  const ms = typeof isoOrDate === "string" ? Date.parse(isoOrDate) : isoOrDate.getTime();
  if (Number.isNaN(ms)) return "—";
  const shifted = new Date(ms + NEPAL_OFFSET_MS);
  const h24 = shifted.getUTCHours();
  const min = String(shifted.getUTCMinutes()).padStart(2, "0");
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${min} ${suffix}`;
}

export function generateBookingReference(): string {
  const datePart = getNepalTodayDateStr().replaceAll("-", "");
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `CR-${datePart}-${suffix}`;
}

export function calculatePriceNpr(
  durationMinutes: number,
  packages: PackageRow[],
  hourlyRateNpr: number
): { total_amount: number; package_name: string | null } {
  const exact = packages.find(
    (p) => p.is_active && p.duration_minutes === durationMinutes
  );
  if (exact) {
    return { total_amount: exact.price_npr, package_name: exact.name };
  }
  const computed = Math.max(
    10,
    Math.round(((durationMinutes / 60) * hourlyRateNpr) / 5) * 5
  );
  return {
    total_amount: computed,
    package_name: `Custom (${durationMinutes} Mins)`,
  };
}

export function rangesOverlap(
  aStartMs: number,
  aEndMs: number,
  bStartMs: number,
  bEndMs: number
): boolean {
  return aStartMs < bEndMs && bStartMs < aEndMs;
}

export async function getBookingSettings(
  supabase: SupabaseClient
): Promise<BookingSettingsRow> {
  const { data, error } = await supabase
    .from("booking_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) return DEFAULT_BOOKING_SETTINGS;
  return data as BookingSettingsRow;
}

/**
 * Syncs expired pending bookings, sends 15-minute reminders, finalizes expired
 * gaming_sessions, and refreshes Rig-01 / all PC live statuses from heartbeats
 * and legacy `sessions`.
 */
export async function runBookingMaintenance(
  supabase: SupabaseClient
): Promise<void> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // 1. Expire unpaid / unverified pending bookings whose hold expired
  const { data: expiredBookings } = await supabase
    .from("bookings")
    .update({ booking_status: "expired", updated_at: nowIso })
    .eq("booking_status", "pending")
    .not("expires_at", "is", null)
    .lte("expires_at", nowIso)
    .select("id, user_id, booking_reference");

  if (expiredBookings && expiredBookings.length > 0) {
    for (const b of expiredBookings) {
      await createNotification({
        userId: b.user_id,
        title: "Booking Expired",
        message: `Booking ${b.booking_reference} expired because payment was not verified in time. The slot has been released.`,
        type: "cancelled",
        link: "/book",
      });
    }
  }

  // 2. Complete expired active gaming_sessions & their bookings
  const { data: expiredSessions } = await supabase
    .from("gaming_sessions")
    .update({ session_status: "completed" })
    .eq("session_status", "active")
    .lte("session_end", nowIso)
    .select("id, booking_id, user_id, pc_id");

  if (expiredSessions && expiredSessions.length > 0) {
    for (const gs of expiredSessions) {
      if (gs.booking_id) {
        await supabase
          .from("bookings")
          .update({ booking_status: "completed", updated_at: nowIso })
          .eq("id", gs.booking_id)
          .eq("booking_status", "active");
      }
      if (gs.user_id) {
        await createNotification({
          userId: gs.user_id,
          title: "Session Completed",
          message: "Your gaming session has ended automatically. Thanks for playing on CloudRig.np!",
          type: "info",
          link: "/book",
        });
      }
    }
  }

  // 3. Send 15-minute reminders for upcoming confirmed bookings
  const in16MinIso = new Date(nowMs + 16 * 60 * 1000).toISOString();
  const { data: upcoming } = await supabase
    .from("bookings")
    .select("id, user_id, booking_reference, start_time, game_name, pc_id, users(email)")
    .eq("booking_status", "confirmed")
    .is("reminded_15m_at", null)
    .gt("start_time", nowIso)
    .lte("start_time", in16MinIso);

  if (upcoming && upcoming.length > 0) {
    for (const b of upcoming) {
      await supabase
        .from("bookings")
        .update({ reminded_15m_at: nowIso })
        .eq("id", b.id);

      const userRel = b.users as { email?: string } | { email?: string }[] | null;
      const userEmail = Array.isArray(userRel)
        ? userRel[0]?.email ?? null
        : userRel?.email ?? null;

      await createNotification({
        userId: b.user_id,
        title: "15-Minute Reminder",
        message: `Your gaming session (${b.booking_reference} — ${b.game_name}) starts at ${formatNepalTimeLabel(b.start_time)} NPT!`,
        type: "reminder",
        link: "/dashboard",
        email: userEmail,
      });
    }
  }

  // 4. Sync Rig-01 heartbeat/status from existing legacy system_config + sessions
  try {
    const config = await getSystemConfig(supabase);
    const { activeSession: legacyActive } = await syncExpiredSessions(supabase, config);

    const { data: pcs } = await supabase
      .from("gaming_pcs")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (pcs && pcs.length > 0) {
      const [activeSessionsRes, soonBookingsRes, maintRes] = await Promise.all([
        supabase
          .from("gaming_sessions")
          .select("pc_id, session_end")
          .eq("session_status", "active")
          .gt("session_end", nowIso),
        supabase
          .from("bookings")
          .select("pc_id, start_time, end_time")
          .in("booking_status", ["confirmed", "active"])
          .lte("start_time", new Date(nowMs + 30 * 60 * 1000).toISOString())
          .gt("end_time", nowIso),
        supabase
          .from("maintenance_blocks")
          .select("pc_id")
          .lte("start_time", nowIso)
          .gt("end_time", nowIso),
      ]);

      const activePcIds = new Set(
        (activeSessionsRes.data ?? []).map((r) => r.pc_id)
      );
      const reservedPcIds = new Set(
        (soonBookingsRes.data ?? []).map((r) => r.pc_id)
      );
      const maintPcIds = new Set((maintRes.data ?? []).map((r) => r.pc_id));

      for (const pc of pcs as GamingPcRow[]) {
        const isPrimaryHost = pc.pc_name === "Rig-01" || pc.sort_order === 1;
        const effectiveHeartbeat = isPrimaryHost
          ? config.last_heartbeat_at ?? pc.last_heartbeat_at
          : pc.last_heartbeat_at;
        const online = isPcOnline(effectiveHeartbeat, nowMs);
        const hasPlaying =
          activePcIds.has(pc.id) || (isPrimaryHost && Boolean(legacyActive));

        let nextStatus: GamingPcRow["status"];
        if (maintPcIds.has(pc.id) || pc.status === "maintenance") {
          nextStatus = "maintenance";
        } else if (hasPlaying) {
          nextStatus = "playing";
        } else if (!online) {
          nextStatus = "offline";
        } else if (reservedPcIds.has(pc.id)) {
          nextStatus = "reserved";
        } else {
          nextStatus = "available";
        }

        const updates: Record<string, unknown> = {};
        if (nextStatus !== pc.status) updates.status = nextStatus;
        if (isPrimaryHost && config.last_heartbeat_at !== pc.last_heartbeat_at) {
          updates.last_heartbeat_at = config.last_heartbeat_at;
        }
        if (isPrimaryHost && !pc.stream_url && config.stream_url) {
          updates.stream_url = config.stream_url;
        }

        if (Object.keys(updates).length > 0) {
          await supabase.from("gaming_pcs").update(updates).eq("id", pc.id);
        }
      }
    }
  } catch (err) {
    console.error("PC status sync error:", err);
  }
}

/**
 * Checks the waiting queue when a PC becomes free and notifies the first
 * eligible customer (respecting upcoming confirmed reservations).
 */
export async function promoteNextQueueCustomer(
  supabase: SupabaseClient,
  pcId: string
): Promise<void> {
  try {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const { data: nextWaiting } = await supabase
      .from("booking_queue")
      .select("*, users(email, full_name)")
      .eq("status", "waiting")
      .or(`preferred_pc_id.is.null,preferred_pc_id.eq.${pcId}`)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!nextWaiting) return;

    const neededEndIso = new Date(
      nowMs + (nextWaiting.duration_minutes || 60) * 60 * 1000
    ).toISOString();

    const { data: conflict } = await supabase
      .from("bookings")
      .select("id")
      .eq("pc_id", pcId)
      .in("booking_status", ["pending", "confirmed", "active"])
      .lt("start_time", neededEndIso)
      .gt("end_time", nowIso)
      .limit(1)
      .maybeSingle();

    if (conflict) return;

    const { data: pc } = await supabase
      .from("gaming_pcs")
      .select("pc_name")
      .eq("id", pcId)
      .maybeSingle();

    await supabase
      .from("booking_queue")
      .update({
        status: "notified",
        assigned_pc_id: pcId,
        notified_at: nowIso,
      })
      .eq("id", nextWaiting.id);

    const userRel = nextWaiting.users as
      | { email?: string; full_name?: string }
      | null;

    await createNotification({
      userId: nextWaiting.user_id,
      title: `${pc?.pc_name ?? "A Gaming PC"} Is Now Available!`,
      message: `It's your turn in the queue! Open CloudRig.np now to reserve and start playing on ${pc?.pc_name ?? "the PC"}.`,
      type: "ready",
      link: "/book",
      email: userRel?.email ?? null,
    });
  } catch (err) {
    console.error("Queue promotion failed:", err);
  }
}
