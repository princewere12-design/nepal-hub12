import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/user-auth";
import { isAdminAuthenticated } from "@/lib/auth";
import { isValidUuid } from "@/lib/session-utils";
import { promoteNextQueueCustomer } from "@/lib/bookings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  const isAdmin = await isAdminAuthenticated();
  if (!user && !isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid session ID." }, { status: 400 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: gs } = await supabase
      .from("gaming_sessions")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (!gs) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }
    if (!isAdmin && gs.user_id !== user!.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const nowIso = new Date().toISOString();
    await supabase
      .from("gaming_sessions")
      .update({ session_status: "force_stopped", session_end: nowIso })
      .eq("id", id);

    if (gs.booking_id) {
      await supabase
        .from("bookings")
        .update({ booking_status: "completed", updated_at: nowIso })
        .eq("id", gs.booking_id);
    }

    await supabase
      .from("gaming_pcs")
      .update({ status: "available" })
      .eq("id", gs.pc_id);

    await promoteNextQueueCustomer(supabase, gs.pc_id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/gaming-sessions/[id]/disconnect error:", err);
    return NextResponse.json(
      { error: "Failed to disconnect session." },
      { status: 500 }
    );
  }
}
