import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  getRemainingSeconds,
  getSystemConfig,
  isValidUuid,
  syncExpiredSessions,
} from "@/lib/session-utils";
import { probeStreamUrl } from "@/lib/stream-probe";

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
    await syncExpiredSessions(supabase, config);

    const { data: session, error } = await supabase
      .from("sessions")
      .select("id, status, end_time")
      .eq("session_token", token)
      .maybeSingle();

    if (error || !session) {
      return NextResponse.json(
        { error: "Session not found." },
        { status: 404 }
      );
    }

    const remaining =
      session.status === "active"
        ? getRemainingSeconds(session.end_time)
        : 0;

    if (session.status !== "active" || remaining <= 0) {
      return NextResponse.json(
        {
          reachable: false,
          frame_blocked: false,
          status: null,
          reason: "Session is not active.",
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    const probe = await probeStreamUrl(config.stream_url);
    return NextResponse.json(probe, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("GET /api/sessions/[token]/stream-check error:", error);
    return NextResponse.json(
      {
        reachable: false,
        frame_blocked: false,
        status: null,
        reason: "Unable to check stream server status.",
      },
      { status: 500 }
    );
  }
}
