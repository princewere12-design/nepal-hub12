import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/user-auth";
import { isAdminAuthenticated } from "@/lib/auth";
import { isValidUuid } from "@/lib/session-utils";
import { formatNepalTimeLabel, NEPAL_OFFSET_MS } from "@/lib/bookings";
import { createNotification } from "@/lib/notifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  start_time: z.string().datetime({ message: "Invalid new start time." }),
  pc_id: z.string().refine(isValidUuid).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  const isAdmin = await isAdminAuthenticated();
  if (!user && !isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid booking ID." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid reschedule request." },
      { status: 400 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: booking } = await supabase
      .from("bookings")
      .select("*, users(email)")
      .eq("id", id)
      .maybeSingle();

    if (!booking) {
      return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    }
    if (!isAdmin && booking.user_id !== user!.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!["pending", "confirmed"].includes(booking.booking_status)) {
      return NextResponse.json(
        { error: `Cannot reschedule a '${booking.booking_status}' booking.` },
        { status: 409 }
      );
    }

    const newStartMs = Date.parse(parsed.data.start_time);
    if (newStartMs <= Date.now()) {
      return NextResponse.json(
        { error: "New start time must be in the future." },
        { status: 400 }
      );
    }
    const newEndMs = newStartMs + booking.duration_minutes * 60 * 1000;
    const newDate = new Date(newStartMs + NEPAL_OFFSET_MS)
      .toISOString()
      .slice(0, 10);
    const targetPcId = parsed.data.pc_id ?? booking.pc_id;

    // Check maintenance conflicts
    const { data: maintHit } = await supabase
      .from("maintenance_blocks")
      .select("reason")
      .eq("pc_id", targetPcId)
      .lt("start_time", new Date(newEndMs).toISOString())
      .gt("end_time", new Date(newStartMs).toISOString())
      .limit(1)
      .maybeSingle();

    if (maintHit) {
      return NextResponse.json(
        { error: `Slot blocked for maintenance (${maintHit.reason}).` },
        { status: 409 }
      );
    }

    const { data: updated, error: updErr } = await supabase
      .from("bookings")
      .update({
        pc_id: targetPcId,
        booking_date: newDate,
        start_time: new Date(newStartMs).toISOString(),
        end_time: new Date(newEndMs).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (updErr) {
      if ((updErr as { code?: string }).code === "23P01") {
        return NextResponse.json(
          { error: "That new time slot overlaps another reservation." },
          { status: 409 }
        );
      }
      throw updErr;
    }

    const userRel = booking.users as { email?: string } | null;
    await createNotification({
      userId: booking.user_id,
      title: "Booking Rescheduled",
      message: `Booking ${booking.booking_reference} moved to ${newDate} at ${formatNepalTimeLabel(updated.start_time)} NPT.`,
      type: "rescheduled",
      link: "/dashboard",
      email: userRel?.email ?? null,
    });

    return NextResponse.json({ ok: true, booking: updated });
  } catch (err) {
    console.error("POST /api/advance-bookings/[id]/reschedule error:", err);
    return NextResponse.json(
      { error: "Failed to reschedule booking." },
      { status: 500 }
    );
  }
}
