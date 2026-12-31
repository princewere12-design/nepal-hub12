import { NextRequest, NextResponse } from "next/server";
import { verifyAgentSecret } from "@/lib/agent-auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  getRemainingSeconds,
  getSystemConfig,
  syncExpiredSessions,
} from "@/lib/session-utils";
import {
  isMissingRelationError,
  runBookingMaintenance,
} from "@/lib/bookings";
import type { AgentStateResponse, SessionRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!process.env.AGENT_SECRET) {
    return NextResponse.json(
      { error: "AGENT_SECRET is not configured on the server." },
      { status: 500 }
    );
  }

  if (!verifyAgentSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const config = await getSystemConfig(supabase);
    const previousHeartbeatMs = config.last_heartbeat_at
      ? Date.parse(config.last_heartbeat_at)
      : null;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Auto-complete any active legacy session whose end_time has passed
    const { expiredSessions, activeSession } = await syncExpiredSessions(
      supabase
    );

    // Opportunistically maintain v2 bookings, reminders, and gaming_sessions
    let v2Active: { id: string; session_end: string } | null = null;
    let v2Ended: { id: string; session_end: string; session_status: string } | null = null;
    try {
      const probe = await supabase.from("gaming_sessions").select("id").limit(1);
      if (!probe.error || !isMissingRelationError(probe.error)) {
        await runBookingMaintenance(supabase);
        const { data: activeGs } = await supabase
          .from("gaming_sessions")
          .select("id, session_end")
          .eq("session_status", "active")
          .gt("session_end", nowIso)
          .order("session_start", { ascending: false })
          .limit(1)
          .maybeSingle();
        v2Active = activeGs ?? null;

        if (!v2Active && previousHeartbeatMs !== null && !Number.isNaN(previousHeartbeatMs)) {
          const { data: endedGs } = await supabase
            .from("gaming_sessions")
            .select("id, session_end, session_status")
            .in("session_status", ["completed", "force_stopped"])
            .order("session_end", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (endedGs && Date.parse(endedGs.session_end) > previousHeartbeatMs) {
            v2Ended = endedGs;
          }
        }
      }
    } catch {
      // Keep legacy agent endpoint rock-solid even before v2 migration runs
    }

    // Update ONLY heartbeat and live PC status — never overwrite stream_url or qr_image_url
    // (avoids clobbering a freshly synced tunnel URL during PC boot or admin updates).
    const hasAnyActive = Boolean(activeSession || v2Active);
    const nextPcStatus = hasAnyActive ? "in_use" : "available";
    await supabase
      .from("system_config")
      .update({
        pc_status: nextPcStatus,
        last_heartbeat_at: nowIso,
      })
      .eq("id", 1);

    if (activeSession) {
      const remainingSeconds = getRemainingSeconds(activeSession.end_time, nowMs);
      const payload: AgentStateResponse = {
        status: "active",
        session_id: activeSession.id,
        end_time: activeSession.end_time,
        remaining_seconds: remainingSeconds,
        should_kill: false,
        server_time: nowIso,
      };
      return NextResponse.json(payload, {
        headers: { "Cache-Control": "no-store, max-age=0" },
      });
    }

    if (v2Active) {
      const remainingSeconds = getRemainingSeconds(v2Active.session_end, nowMs);
      const payload: AgentStateResponse = {
        status: "active",
        session_id: v2Active.id,
        end_time: v2Active.session_end,
        remaining_seconds: remainingSeconds,
        should_kill: false,
        server_time: nowIso,
      };
      return NextResponse.json(payload, {
        headers: { "Cache-Control": "no-store, max-age=0" },
      });
    }

    // Determine whether the Windows agent must terminate the game & lock now:
    // 1. An active session just expired on this request.
    let shouldKill = expiredSessions.length > 0;
    let status: AgentStateResponse["status"] = shouldKill ? "completed" : "idle";
    let endedSession: SessionRow | null = expiredSessions[0] ?? null;

    if (!shouldKill && v2Ended) {
      shouldKill = true;
      status =
        v2Ended.session_status === "force_stopped"
          ? "force_stopped"
          : "completed";
      const payload: AgentStateResponse = {
        status,
        session_id: v2Ended.id,
        end_time: v2Ended.session_end,
        remaining_seconds: 0,
        should_kill: true,
        server_time: nowIso,
      };
      return NextResponse.json(payload, {
        headers: { "Cache-Control": "no-store, max-age=0" },
      });
    }

    // 2. Or a session was force-stopped / completed since the agent's previous heartbeat
    if (!shouldKill && previousHeartbeatMs !== null && !Number.isNaN(previousHeartbeatMs)) {
      const { data: recentEnded } = await supabase
        .from("sessions")
        .select("*")
        .in("status", ["completed", "force_stopped"])
        .not("end_time", "is", null)
        .order("end_time", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (recentEnded && recentEnded.end_time) {
        const endMs = Date.parse(recentEnded.end_time);
        if (!Number.isNaN(endMs) && endMs > previousHeartbeatMs) {
          shouldKill = true;
          status =
            recentEnded.status === "force_stopped"
              ? "force_stopped"
              : "completed";
          endedSession = recentEnded as SessionRow;
        }
      }
    }

    const payload: AgentStateResponse = {
      status,
      session_id: endedSession ? endedSession.id : null,
      end_time: endedSession ? endedSession.end_time : null,
      remaining_seconds: 0,
      should_kill: shouldKill,
      server_time: nowIso,
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("GET /api/agent/state error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
