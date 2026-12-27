import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidUuid } from "@/lib/session-utils";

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

    const { data, error } = await supabase
      .from("sessions")
      .update({ status: "rejected" })
      .eq("id", session_id)
      .eq("status", "pending")
      .select("id, status")
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return NextResponse.json(
        { error: "Pending booking not found or already processed." },
        { status: 404 }
      );
    }

    return NextResponse.json({ ok: true, session: data });
  } catch (error) {
    console.error("POST /api/admin/reject error:", error);
    return NextResponse.json(
      { error: "Failed to reject booking." },
      { status: 500 }
    );
  }
}
