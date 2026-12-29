import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/user-auth";
import { isAdminAuthenticated } from "@/lib/auth";
import { isValidUuid } from "@/lib/session-utils";
import { getBookingSettings, promoteNextQueueCustomer } from "@/lib/bookings";
import { createNotification } from "@/lib/notifications";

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
    return NextResponse.json({ error: "Invalid booking ID." }, { status: 400 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: booking, error } = await supabase
      .from("bookings")
      .select("*, users(email)")
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!booking) {
      return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    }

    if (!isAdmin && booking.user_id !== user!.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (
      !["pending", "confirmed"].includes(booking.booking_status)
    ) {
      return NextResponse.json(
        { error: `Cannot cancel a '${booking.booking_status}' booking.` },
        { status: 409 }
      );
    }

    if (!isAdmin && booking.booking_status === "confirmed") {
      const settings = await getBookingSettings(supabase);
      const minutesUntil = (Date.parse(booking.start_time) - Date.now()) / 60000;
      if (minutesUntil < settings.cancellation_cutoff_minutes) {
        return NextResponse.json(
          {
            error: `Confirmed bookings must be cancelled at least ${settings.cancellation_cutoff_minutes} minutes before start time.`,
          },
          { status: 400 }
        );
      }
    }

    const { data: updated, error: updErr } = await supabase
      .from("bookings")
      .update({
        booking_status: "cancelled",
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (updErr) throw updErr;

    const userRel = booking.users as { email?: string } | null;
    await createNotification({
      userId: booking.user_id,
      title: "Booking Cancelled",
      message: `Booking ${booking.booking_reference} has been cancelled and the slot released.`,
      type: "cancelled",
      link: "/book",
      email: userRel?.email ?? null,
    });

    await promoteNextQueueCustomer(supabase, booking.pc_id);
    return NextResponse.json({ ok: true, booking: updated });
  } catch (err) {
    console.error("POST /api/advance-bookings/[id]/cancel error:", err);
    return NextResponse.json(
      { error: "Failed to cancel booking." },
      { status: 500 }
    );
  }
}
