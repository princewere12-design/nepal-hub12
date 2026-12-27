import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  getRemainingSeconds,
  getSystemConfig,
  isValidUuid,
  syncExpiredSessions,
} from "@/lib/session-utils";
import type { PublicSessionResponse, SessionStatus } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    if (!token || !isValidUuid(token)) {
      return NextResponse.json(
        { error: "Invalid session token." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const config = await getSystemConfig(supabase);

    // Ensure expired active sessions are finalized before reading
    await syncExpiredSessions(supabase, config);

    const { data: session, error } = await supabase
      .from("sessions")
      .select(
        "id, session_token, player_name, package_id, duration_minutes, amount_npr, transaction_id, status, created_at, started_at, end_time, packages(name)"
      )
      .eq("session_token", token)
      .maybeSingle();

    if (error) {
      console.error("Session lookup failed:", error);
      return NextResponse.json(
        { error: "Failed to load session." },
        { status: 500 }
      );
    }

    if (!session) {
      return NextResponse.json(
        { error: "Session not found." },
        { status: 404 }
      );
    }

    const nowMs = Date.now();
    let status = session.status as SessionStatus;
    const remainingSeconds =
      status === "active" ? getRemainingSeconds(session.end_time, nowMs) : 0;

    // Double guard: if clock passed end_time right now, treat as completed immediately
    if (status === "active" && remainingSeconds <= 0) {
      status = "completed";
    }

    // SECURITY REQUIREMENT:
    // NEVER return stream_url unless status === 'active' AND end_time > now().
    const allowStream =
      status === "active" &&
      remainingSeconds > 0 &&
      Boolean(session.end_time) &&
      Date.parse(session.end_time as string) > nowMs &&
      Boolean(config.stream_url.trim());

    const pkgRelation = session.packages as
      | { name?: string }
      | { name?: string }[]
      | null;
    const packageName = Array.isArray(pkgRelation)
      ? (pkgRelation[0]?.name ?? null)
      : (pkgRelation?.name ?? null);

    const payload: PublicSessionResponse = {
      id: session.id,
      session_token: session.session_token,
      player_name: session.player_name,
      package_name: packageName,
      duration_minutes: session.duration_minutes,
      amount_npr: session.amount_npr,
      transaction_id: session.transaction_id,
      status,
      created_at: session.created_at,
      started_at: session.started_at,
      end_time: session.end_time,
      remaining_seconds: remainingSeconds,
      stream_url: allowStream ? config.stream_url.trim() : null,
      server_time: new Date(nowMs).toISOString(),
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("GET /api/sessions/[token] error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
