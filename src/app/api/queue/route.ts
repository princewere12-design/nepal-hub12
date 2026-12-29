import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/user-auth";
import { isValidUuid } from "@/lib/session-utils";
import { isMissingRelationError, runBookingMaintenance } from "@/lib/bookings";
import { createNotification } from "@/lib/notifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const joinSchema = z.object({
  preferred_pc_id: z.string().refine(isValidUuid).nullable().optional(),
  duration_minutes: z.number().int().min(15).max(480).default(60),
  game_name: z.string().trim().min(1).max(80).default("VODKA Game"),
});

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const probe = await supabase.from("booking_queue").select("id").limit(1);
    if (probe.error && isMissingRelationError(probe.error)) {
      return NextResponse.json({
        migration_required: true,
        total_waiting: 0,
        my_entry: null,
        my_position: null,
        estimated_wait_minutes: null,
      });
    }

    await runBookingMaintenance(supabase);
    const user = await getCurrentUser();

    const { data: allWaiting } = await supabase
      .from("booking_queue")
      .select("id, user_id, preferred_pc_id, duration_minutes, game_name, status, assigned_pc_id, notified_at, created_at")
      .in("status", ["waiting", "notified"])
      .order("created_at", { ascending: true });

    const waitingList = allWaiting ?? [];
    const myIdx = user
      ? waitingList.findIndex((item) => item.user_id === user.id)
      : -1;
    const myEntry = myIdx >= 0 ? waitingList[myIdx] : null;

    // Only provide an estimated wait time if we have a real active session end time
    let estimatedWaitMinutes: number | null = null;
    if (myEntry && myEntry.status === "waiting") {
      const { data: activeSessions } = await supabase
        .from("gaming_sessions")
        .select("session_end")
        .eq("session_status", "active")
        .gt("session_end", new Date().toISOString())
        .order("session_end", { ascending: true })
        .limit(1);

      if (activeSessions && activeSessions.length > 0) {
        const soonestMs = Date.parse(activeSessions[0].session_end);
        const mins = Math.max(1, Math.ceil((soonestMs - Date.now()) / 60000));
        estimatedWaitMinutes = mins + myIdx * 30;
      }
    }

    return NextResponse.json({
      migration_required: false,
      total_waiting: waitingList.length,
      my_entry: myEntry,
      my_position: myIdx >= 0 ? myIdx + 1 : null,
      estimated_wait_minutes: estimatedWaitMinutes,
    });
  } catch (err) {
    console.error("GET /api/queue error:", err);
    return NextResponse.json(
      { error: "Unable to load queue status." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Please sign in before joining the queue." },
      { status: 401 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = joinSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid queue request." },
      { status: 400 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase
      .from("booking_queue")
      .select("id")
      .eq("user_id", user.id)
      .in("status", ["waiting", "notified"])
      .maybeSingle();

    if (existing) {
      return NextResponse.json(
        { error: "You are already in the waiting queue." },
        { status: 409 }
      );
    }

    const { data: entry, error } = await supabase
      .from("booking_queue")
      .insert({
        user_id: user.id,
        preferred_pc_id: parsed.data.preferred_pc_id ?? null,
        duration_minutes: parsed.data.duration_minutes,
        game_name: parsed.data.game_name,
        status: "waiting",
      })
      .select("*")
      .single();

    if (error) throw error;

    await createNotification({
      userId: user.id,
      title: "Joined Waiting Queue",
      message: `You're in the queue for ${parsed.data.game_name} (${parsed.data.duration_minutes} mins). We'll notify you as soon as a PC opens up.`,
      type: "queue",
      link: "/dashboard",
      email: user.email,
    });

    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    console.error("POST /api/queue error:", err);
    return NextResponse.json(
      { error: "Failed to join waiting queue." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = getSupabaseAdmin();
    await supabase
      .from("booking_queue")
      .update({ status: "cancelled" })
      .eq("user_id", user.id)
      .in("status", ["waiting", "notified"]);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/queue error:", err);
    return NextResponse.json(
      { error: "Failed to cancel queue entry." },
      { status: 500 }
    );
  }
}
