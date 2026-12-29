import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidUuid } from "@/lib/session-utils";
import { createNotification } from "@/lib/notifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  queue_id: z.string().refine(isValidUuid),
  action: z.enum(["notify", "cancel"]),
  pc_id: z.string().refine(isValidUuid).optional(),
});

export async function POST(request: NextRequest) {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: entry } = await supabase
      .from("booking_queue")
      .select("*, users(email)")
      .eq("id", parsed.data.queue_id)
      .maybeSingle();

    if (!entry) {
      return NextResponse.json(
        { error: "Queue entry not found." },
        { status: 404 }
      );
    }

    if (parsed.data.action === "cancel") {
      await supabase
        .from("booking_queue")
        .update({ status: "cancelled" })
        .eq("id", entry.id);
      return NextResponse.json({ ok: true });
    }

    await supabase
      .from("booking_queue")
      .update({
        status: "notified",
        assigned_pc_id: parsed.data.pc_id ?? entry.preferred_pc_id ?? null,
        notified_at: new Date().toISOString(),
      })
      .eq("id", entry.id);

    await createNotification({
      userId: entry.user_id,
      title: "A Gaming PC Is Ready for You!",
      message:
        "You're up next in the queue! Head to CloudRig.np/book now to lock in your session.",
      type: "ready",
      link: "/book",
      email: (entry.users as { email?: string } | null)?.email ?? null,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/admin/queue/assign error:", err);
    return NextResponse.json(
      { error: "Failed to update queue." },
      { status: 500 }
    );
  }
}
