import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidUuid } from "@/lib/session-utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  session_id: z.string().refine(isValidUuid, "Invalid session_id."),
  minutes: z
    .number()
    .int()
    .min(1, "Minutes must be at least 1.")
    .max(240, "Cannot add more than 240 minutes at once."),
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

    const { session_id, minutes } = parsed.data;
    const supabase = getSupabaseAdmin();

    const { data: session, error: findErr } = await supabase
      .from("sessions")
      .select("id, status, end_time, duration_minutes")
      .eq("id", session_id)
      .maybeSingle();

    if (findErr) throw findErr;
    if (!session || session.status !== "active") {
      return NextResponse.json(
        { error: "Active session not found." },
        { status: 404 }
      );
    }

    const nowMs = Date.now();
    const currentEndMs = session.end_time ? Date.parse(session.end_time) : nowMs;
    const baseMs = Number.isNaN(currentEndMs) ? nowMs : Math.max(nowMs, currentEndMs);
    const newEndTimeIso = new Date(baseMs + minutes * 60 * 1000).toISOString();

    const { data: updated, error: updateErr } = await supabase
      .from("sessions")
      .update({
        end_time: newEndTimeIso,
        duration_minutes: Math.min(2880, session.duration_minutes + minutes),
      })
      .eq("id", session_id)
      .eq("status", "active")
      .select("*")
      .single();

    if (updateErr) throw updateErr;

    return NextResponse.json({ ok: true, session: updated });
  } catch (error) {
    console.error("POST /api/admin/extend error:", error);
    return NextResponse.json(
      { error: "Failed to extend session." },
      { status: 500 }
    );
  }
}
