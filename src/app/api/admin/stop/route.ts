import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  getSystemConfig,
  isPcOnline,
  isValidUuid,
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
    const nowIso = new Date().toISOString();

    const { data: stopped, error } = await supabase
      .from("sessions")
      .update({
        status: "force_stopped",
        end_time: nowIso,
      })
      .eq("id", session_id)
      .eq("status", "active")
      .select("*")
      .maybeSingle();

    if (error) throw error;
    if (!stopped) {
      return NextResponse.json(
        { error: "Active session not found or already ended." },
        { status: 404 }
      );
    }

    await supabase
      .from("system_config")
      .update({
        pc_status: isPcOnline(config.last_heartbeat_at) ? "available" : "offline",
      })
      .eq("id", 1);

    return NextResponse.json({ ok: true, session: stopped });
  } catch (error) {
    console.error("POST /api/admin/stop error:", error);
    return NextResponse.json(
      { error: "Failed to force stop session." },
      { status: 500 }
    );
  }
}
