import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/user-auth";
import {
  getRemainingSeconds,
  isValidUuid,
  syncExpiredSessions,
} from "@/lib/session-utils";
import { isMissingRelationError } from "@/lib/bookings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    await syncExpiredSessions(supabase);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // 1. Check logged-in user's active v2 reservation session (Google / email login)
    const user = await getCurrentUser();
    if (user) {
      try {
        const { data: gs, error } = await supabase
          .from("gaming_sessions")
          .select("id, game_name, session_end, session_status, gaming_pcs(pc_name)")
          .eq("user_id", user.id)
          .eq("session_status", "active")
          .gt("session_end", nowIso)
          .order("session_start", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!error && gs) {
          const pcName =
            (gs.gaming_pcs as { pc_name?: string } | null)?.pc_name ?? "Rig-01";
          return NextResponse.json(
            {
              session: {
                kind: "dashboard",
                status: "active",
                href: "/dashboard",
                title: `${gs.game_name} (${pcName})`,
                remaining_seconds: getRemainingSeconds(gs.session_end, nowMs),
              },
            },
            { headers: { "Cache-Control": "no-store, max-age=0" } }
          );
        }
      } catch (e) {
        if (!isMissingRelationError(e)) {
          // ignore safely
        }
      }
    }

    // 2. Check persistent cookie from quick QR booking (works for both Google-logged-in & guest players)
    const cookieStore = await cookies();
    const savedToken = cookieStore.get("gr_active_session_token")?.value;
    if (savedToken && isValidUuid(savedToken)) {
      const { data: s } = await supabase
        .from("sessions")
        .select("session_token, player_name, status, end_time, duration_minutes, packages(name)")
        .eq("session_token", savedToken)
        .maybeSingle();

      if (s && (s.status === "pending" || s.status === "active")) {
        const rem =
          s.status === "active" ? getRemainingSeconds(s.end_time, nowMs) : 0;
        if (s.status === "pending" || rem > 0) {
          const pkgRel = s.packages as { name?: string } | { name?: string }[] | null;
          const pkgName = Array.isArray(pkgRel)
            ? pkgRel[0]?.name
            : pkgRel?.name;
          return NextResponse.json(
            {
              session: {
                kind: "quick",
                status: s.status,
                href: `/session/${s.session_token}`,
                title: pkgName ? `${pkgName} Session` : "Your Game Session",
                remaining_seconds: rem,
              },
            },
            { headers: { "Cache-Control": "no-store, max-age=0" } }
          );
        }
      }

      // Session ended or invalid -> clear stale cookie cleanly
      const cleared = NextResponse.json(
        { session: null },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
      cleared.cookies.set("gr_active_session_token", "", {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 0,
      });
      return cleared;
    }

    return NextResponse.json(
      { session: null },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    console.error("GET /api/sessions/current error:", err);
    return NextResponse.json({ session: null });
  }
}
