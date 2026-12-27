import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  getSystemConfig,
  isPcOnline,
  isValidUuid,
  syncExpiredSessions,
} from "@/lib/session-utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  session_id: z.string().refine(isValidUuid, "Invalid session_id."),
});

export async function POST(request: NextRequest) {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  try {
    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request." },
        { status: 400 }
      );
    }

    const { session_id } = parsed.data;
    const supabase = getSupabaseAdmin();
    const config = await getSystemConfig(supabase);

    // Finalize any expired active session first
    const { activeSession } = await syncExpiredSessions(supabase, config);
    if (activeSession) {
      return NextResponse.json(
        {
          error:
            "Another session is currently active. Stop it before approving a new player.",
        },
        { status: 409 }
      );
    }

    const { data: pending, error: pendingErr } = await supabase
      .from("sessions")
      .select("id, status, duration_minutes")
      .eq("id", session_id)
      .maybeSingle();

    if (pendingErr) throw pendingErr;
    if (!pending) {
      return NextResponse.json(
        { error: "Booking not found." },
        { status: 404 }
      );
    }

    if (pending.status !== "pending") {
      return NextResponse.json(
        { error: `Booking is already '${pending.status}'.` },
        { status: 409 }
      );
    }

    const startedAtMs = Date.now();
    const endTimeMs = startedAtMs + pending.duration_minutes * 60 * 1000;
    const startedAtIso = new Date(startedAtMs).toISOString();
    const endTimeIso = new Date(endTimeMs).toISOString();

    const { data: updated, error: updateErr } = await supabase
      .from("sessions")
      .update({
        status: "active",
        started_at: startedAtIso,
        end_time: endTimeIso,
      })
      .eq("id", session_id)
      .eq("status", "pending")
      .select("*")
      .single();

    if (updateErr) {
      // Unique index violation (another request activated a session concurrently)
      if ((updateErr as { code?: string }).code === "23505") {
        return NextResponse.json(
          { error: "Another session was just activated. Please refresh." },
          { status: 409 }
        );
      }
      throw updateErr;
    }

    await supabase
      .from("system_config")
      .update({
        pc_status: isPcOnline(config.last_heartbeat_at, startedAtMs)
          ? "in_use"
          : "offline",
      })
      .eq("id", 1);

    return NextResponse.json({ ok: true, session: updated });
  } catch (error) {
    console.error("POST /api/admin/approve error:", error);
    return NextResponse.json(
      { error: "Failed to approve session." },
      { status: 500 }
    );
  }
}
