import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidUuid } from "@/lib/session-utils";
import {
  formatNepalTimeLabel,
  NEPAL_OFFSET_MS,
  promoteNextQueueCustomer,
} from "@/lib/bookings";
import { createNotification } from "@/lib/notifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const actionSchema = z.object({
  action: z.enum([
    "approve",
    "reject",
    "cancel",
    "start_session",
    "extend_session",
    "stop_session",
    "assign_pc",
    "reschedule",
  ]),
  booking_id: z.string().refine(isValidUuid).optional(),
  session_id: z.string().refine(isValidUuid).optional(),
  pc_id: z.string().refine(isValidUuid).optional(),
  start_time: z.string().datetime().optional(),
  minutes: z.number().int().min(5).max(240).optional(),
});

export async function POST(request: NextRequest) {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  const body = await request.json().catch(() => null);
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid admin action." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  try {
    const { action, booking_id, session_id, pc_id, start_time, minutes } =
      parsed.data;

    if (action === "extend_session" && session_id) {
      const addMins = minutes ?? 15;
      const { data: gs } = await supabase
        .from("gaming_sessions")
        .select("*")
        .eq("id", session_id)
        .eq("session_status", "active")
        .maybeSingle();
      if (!gs) {
        return NextResponse.json(
          { error: "Active session not found." },
          { status: 404 }
        );
      }
      const newEnd = new Date(
        Math.max(Date.now(), Date.parse(gs.session_end)) + addMins * 60000
      ).toISOString();
      await supabase
        .from("gaming_sessions")
        .update({ session_end: newEnd })
        .eq("id", session_id);
      if (gs.booking_id) {
        await supabase
          .from("bookings")
          .update({ end_time: newEnd, updated_at: nowIso })
          .eq("id", gs.booking_id);
      }
      return NextResponse.json({ ok: true, session_end: newEnd });
    }

    if (action === "stop_session" && session_id) {
      const { data: gs } = await supabase
        .from("gaming_sessions")
        .select("*")
        .eq("id", session_id)
        .maybeSingle();
      if (!gs) {
        return NextResponse.json(
          { error: "Session not found." },
          { status: 404 }
        );
      }
      await supabase
        .from("gaming_sessions")
        .update({ session_status: "force_stopped", session_end: nowIso })
        .eq("id", session_id);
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
    }

    if (!booking_id) {
      return NextResponse.json(
        { error: "booking_id is required." },
        { status: 400 }
      );
    }

    const { data: booking } = await supabase
      .from("bookings")
      .select("*, users(email), gaming_pcs(pc_name)")
      .eq("id", booking_id)
      .maybeSingle();

    if (!booking) {
      return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    }

    const userEmail = (booking.users as { email?: string } | null)?.email ?? null;
    const pcName =
      (booking.gaming_pcs as { pc_name?: string } | null)?.pc_name ?? "Rig-01";

    if (action === "approve") {
      const { error } = await supabase
        .from("bookings")
        .update({
          booking_status: "confirmed",
          payment_status: "paid",
          expires_at: null,
          updated_at: nowIso,
        })
        .eq("id", booking_id);
      if (error) throw error;

      await createNotification({
        userId: booking.user_id,
        title: "Booking Confirmed & Paid!",
        message: `Your payment is verified! ${booking.booking_reference} on ${pcName} at ${formatNepalTimeLabel(booking.start_time)} NPT is confirmed.`,
        type: "payment",
        link: "/dashboard",
        email: userEmail,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "reject") {
      await supabase
        .from("bookings")
        .update({
          booking_status: "rejected",
          payment_status: "failed",
          updated_at: nowIso,
        })
        .eq("id", booking_id);
      await createNotification({
        userId: booking.user_id,
        title: "Booking Rejected",
        message: `Booking ${booking.booking_reference} could not be verified and was rejected. Contact support if you paid.`,
        type: "cancelled",
        link: "/book",
        email: userEmail,
      });
      await promoteNextQueueCustomer(supabase, booking.pc_id);
      return NextResponse.json({ ok: true });
    }

    if (action === "cancel") {
      await supabase
        .from("bookings")
        .update({ booking_status: "cancelled", updated_at: nowIso })
        .eq("id", booking_id);
      await createNotification({
        userId: booking.user_id,
        title: "Booking Cancelled",
        message: `Admin cancelled booking ${booking.booking_reference}.`,
        type: "cancelled",
        link: "/book",
        email: userEmail,
      });
      await promoteNextQueueCustomer(supabase, booking.pc_id);
      return NextResponse.json({ ok: true });
    }

    if (action === "assign_pc" && pc_id) {
      const { error } = await supabase
        .from("bookings")
        .update({ pc_id, updated_at: nowIso })
        .eq("id", booking_id);
      if (error) {
        if ((error as { code?: string }).code === "23P01") {
          return NextResponse.json(
            { error: "That PC already has an overlapping booking." },
            { status: 409 }
          );
        }
        throw error;
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "reschedule" && start_time) {
      const newStartMs = Date.parse(start_time);
      const newEndMs = newStartMs + booking.duration_minutes * 60000;
      const newDate = new Date(newStartMs + NEPAL_OFFSET_MS)
        .toISOString()
        .slice(0, 10);
      const { error } = await supabase
        .from("bookings")
        .update({
          booking_date: newDate,
          start_time: new Date(newStartMs).toISOString(),
          end_time: new Date(newEndMs).toISOString(),
          updated_at: nowIso,
        })
        .eq("id", booking_id);
      if (error) {
        if ((error as { code?: string }).code === "23P01") {
          return NextResponse.json(
            { error: "New slot overlaps an existing booking." },
            { status: 409 }
          );
        }
        throw error;
      }
      await createNotification({
        userId: booking.user_id,
        title: "Booking Rescheduled by Admin",
        message: `Booking ${booking.booking_reference} moved to ${newDate} at ${formatNepalTimeLabel(newStartMs.toString())} NPT.`,
        type: "rescheduled",
        link: "/dashboard",
        email: userEmail,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "start_session") {
      const sessionStart = new Date();
      const sessionEnd = new Date(
        sessionStart.getTime() + booking.duration_minutes * 60000
      );

      const { data: gs, error: gsErr } = await supabase
        .from("gaming_sessions")
        .insert({
          user_id: booking.user_id,
          pc_id: booking.pc_id,
          booking_id: booking.id,
          game_name: booking.game_name || "VODKA Game",
          session_start: sessionStart.toISOString(),
          session_end: sessionEnd.toISOString(),
          session_status: "active",
        })
        .select("*")
        .single();

      if (gsErr) {
        if ((gsErr as { code?: string }).code === "23505") {
          return NextResponse.json(
            { error: `${pcName} already has an active gaming session.` },
            { status: 409 }
          );
        }
        throw gsErr;
      }

      await supabase
        .from("bookings")
        .update({
          booking_status: "active",
          payment_status: "paid",
          updated_at: nowIso,
        })
        .eq("id", booking.id);

      await supabase
        .from("gaming_pcs")
        .update({ status: "playing" })
        .eq("id", booking.pc_id);

      await createNotification({
        userId: booking.user_id,
        title: `${pcName} Is Ready — Play Now!`,
        message: `Your session (${booking.booking_reference}) is now live! Open your dashboard to connect immediately.`,
        type: "ready",
        link: "/dashboard",
        email: userEmail,
      });

      return NextResponse.json({ ok: true, session: gs });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    console.error("POST /api/admin/bookings/action error:", err);
    return NextResponse.json(
      { error: "Admin booking action failed." },
      { status: 500 }
    );
  }
}
