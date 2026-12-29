import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  getCurrentUser,
  isGoogleOAuthConfigured,
  sanitizeUser,
} from "@/lib/user-auth";
import { getRemainingSeconds, getSystemConfig } from "@/lib/session-utils";
import { getBookingSettings, runBookingMaintenance } from "@/lib/bookings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = getSupabaseAdmin();
    await runBookingMaintenance(supabase);
    const [settings, sysConfig] = await Promise.all([
      getBookingSettings(supabase),
      getSystemConfig(supabase),
    ]);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const [activeRes, bookingsRes, notifRes, queueRes] = await Promise.all([
      supabase
        .from("gaming_sessions")
        .select("*, gaming_pcs(pc_name, stream_url)")
        .eq("user_id", user.id)
        .eq("session_status", "active")
        .gt("session_end", nowIso)
        .order("session_start", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("bookings")
        .select("*, gaming_pcs(pc_name)")
        .eq("user_id", user.id)
        .order("start_time", { ascending: false })
        .limit(40),
      supabase
        .from("notifications")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("booking_queue")
        .select("id, user_id, status, duration_minutes, game_name, assigned_pc_id, created_at")
        .in("status", ["waiting", "notified"])
        .order("created_at", { ascending: true }),
    ]);

    let liveSession = null;
    if (activeRes.data) {
      const pcRel = activeRes.data.gaming_pcs as {
        pc_name?: string;
        stream_url?: string;
      } | null;
      const remaining = getRemainingSeconds(activeRes.data.session_end, nowMs);
      const effectiveStreamUrl =
        remaining > 0
          ? pcRel?.stream_url?.trim() || sysConfig.stream_url.trim() || null
          : null;

      liveSession = {
        id: activeRes.data.id,
        pc_id: activeRes.data.pc_id,
        pc_name: pcRel?.pc_name ?? "Rig-01",
        booking_id: activeRes.data.booking_id,
        game_name: activeRes.data.game_name,
        session_start: activeRes.data.session_start,
        session_end: activeRes.data.session_end,
        session_status: activeRes.data.session_status,
        session_token: activeRes.data.session_token,
        remaining_seconds: remaining,
        stream_url: effectiveStreamUrl,
      };
    }

    const bookings = (bookingsRes.data ?? []).map((b) => {
      const pcRel = b.gaming_pcs as { pc_name?: string } | null;
      return { ...b, pc_name: pcRel?.pc_name ?? "Rig-01" };
    });

    const queueList = queueRes.data ?? [];
    const myQueueIdx = queueList.findIndex((q) => q.user_id === user.id);
    const myQueue =
      myQueueIdx >= 0
        ? { ...queueList[myQueueIdx], position: myQueueIdx + 1 }
        : null;

    const notifications = notifRes.data ?? [];
    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return NextResponse.json(
      {
        user: sanitizeUser(user),
        google_oauth_enabled: isGoogleOAuthConfigured(),
        live_session: liveSession,
        bookings,
        queue: myQueue,
        notifications,
        unread_count: unreadCount,
        settings,
        server_time: nowIso,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    console.error("GET /api/dashboard error:", err);
    return NextResponse.json(
      { error: "Unable to load customer dashboard." },
      { status: 500 }
    );
  }
}
