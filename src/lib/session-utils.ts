import type { SupabaseClient } from "@supabase/supabase-js";
import type { PcStatus, SessionRow, SystemConfigRow } from "./types";

export const HEARTBEAT_TIMEOUT_SECONDS = 30;

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function getHeartbeatAgeSeconds(
  lastHeartbeatAt: string | null,
  nowMs: number = Date.now()
): number | null {
  if (!lastHeartbeatAt) return null;
  const ts = Date.parse(lastHeartbeatAt);
  if (Number.isNaN(ts)) return null;
  return Math.max(0, Math.floor((nowMs - ts) / 1000));
}

export function isPcOnline(
  lastHeartbeatAt: string | null,
  nowMs: number = Date.now()
): boolean {
  const age = getHeartbeatAgeSeconds(lastHeartbeatAt, nowMs);
  return age !== null && age <= HEARTBEAT_TIMEOUT_SECONDS;
}

export function getRemainingSeconds(
  endTime: string | null,
  nowMs: number = Date.now()
): number {
  if (!endTime) return 0;
  const endMs = Date.parse(endTime);
  if (Number.isNaN(endMs)) return 0;
  return Math.max(0, Math.ceil((endMs - nowMs) / 1000));
}

export function computePcStatus(
  lastHeartbeatAt: string | null,
  hasActiveSession: boolean,
  nowMs: number = Date.now()
): PcStatus {
  if (!isPcOnline(lastHeartbeatAt, nowMs)) {
    return "offline";
  }
  return hasActiveSession ? "in_use" : "available";
}

export function isValidHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isValidImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//");
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export async function getSystemConfig(
  supabase: SupabaseClient
): Promise<SystemConfigRow> {
  const { data, error } = await supabase
    .from("system_config")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (data) {
    return data as SystemConfigRow;
  }

  const fallback: SystemConfigRow = {
    id: 1,
    stream_url: "",
    qr_image_url: "/qr.jpg",
    pc_status: "offline",
    last_heartbeat_at: null,
  };

  const { data: inserted } = await supabase
    .from("system_config")
    .upsert(fallback, { onConflict: "id" })
    .select("*")
    .single();

  return (inserted as SystemConfigRow) ?? fallback;
}

export interface SyncResult {
  expiredSessions: SessionRow[];
  activeSession: SessionRow | null;
}

/**
 * Marks any active session whose end_time <= now() as `completed`,
 * returns the currently valid active session (if any), and refreshes
 * system_config.pc_status when appropriate.
 */
export async function syncExpiredSessions(
  supabase: SupabaseClient,
  config?: SystemConfigRow
): Promise<SyncResult> {
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  const { data: expiredData, error: expiredErr } = await supabase
    .from("sessions")
    .update({ status: "completed" })
    .eq("status", "active")
    .lte("end_time", nowIso)
    .select("*");

  if (expiredErr) {
    throw expiredErr;
  }

  const expiredSessions = (expiredData ?? []) as SessionRow[];

  const { data: activeData, error: activeErr } = await supabase
    .from("sessions")
    .select("*")
    .eq("status", "active")
    .gt("end_time", nowIso)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (activeErr) {
    throw activeErr;
  }

  const activeSession = (activeData as SessionRow | null) ?? null;

  if (config) {
    const desiredStatus = computePcStatus(
      config.last_heartbeat_at,
      Boolean(activeSession),
      nowMs
    );
    if (desiredStatus !== config.pc_status) {
      await supabase
        .from("system_config")
        .update({ pc_status: desiredStatus })
        .eq("id", 1);
      config.pc_status = desiredStatus;
    }
  }

  return { expiredSessions, activeSession };
}
