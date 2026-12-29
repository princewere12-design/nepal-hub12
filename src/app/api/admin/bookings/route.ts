import { NextRequest, NextResponse } from "next/server";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin, SCREENSHOT_BUCKET } from "@/lib/supabase/admin";
import {
  getBookingSettings,
  getNepalTodayDateStr,
  isMissingRelationError,
  NEPAL_OFFSET_MS,
  runBookingMaintenance,
} from "@/lib/bookings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  try {
    const supabase = getSupabaseAdmin();
    const probe = await supabase.from("bookings").select("id").limit(1);
    if (probe.error && isMissingRelationError(probe.error)) {
      return NextResponse.json(
        {
          migration_required: true,
          bookings: [],
          pcs: [],
          maintenance_blocks: [],
          queue: [],
          settings: null,
        },
        { status: 200 }
      );
    }

    await runBookingMaintenance(supabase);
    const settings = await getBookingSettings(supabase);

    const { searchParams } = new URL(request.url);
    const filter = searchParams.get("filter") || "all"; // today|tomorrow|week|month|pending|confirmed|cancelled|completed|all
    const todayStr = getNepalTodayDateStr();
    const [yr, mo, dy] = todayStr.split("-").map(Number);

    let query = supabase
      .from("bookings")
      .select("*, gaming_pcs(pc_name), users(full_name, email, phone)")
      .order("start_time", { ascending: false })
      .limit(150);

    if (filter === "today") {
      query = query.eq("booking_date", todayStr);
    } else if (filter === "tomorrow") {
      const tom = new Date(Date.UTC(yr, mo - 1, dy + 1))
        .toISOString()
        .slice(0, 10);
      query = query.eq("booking_date", tom);
    } else if (filter === "week") {
      const endWeek = new Date(Date.UTC(yr, mo - 1, dy + 7))
        .toISOString()
        .slice(0, 10);
      query = query.gte("booking_date", todayStr).lte("booking_date", endWeek);
    } else if (filter === "month") {
      const startM = `${yr}-${String(mo).padStart(2, "0")}-01`;
      const endM = new Date(Date.UTC(yr, mo, 0)).toISOString().slice(0, 10);
      query = query.gte("booking_date", startM).lte("booking_date", endM);
    } else if (
      ["pending", "confirmed", "active", "cancelled", "completed", "rejected"].includes(
        filter
      )
    ) {
      query = query.eq("booking_status", filter);
    }

    const [bookingsRes, pcsRes, maintRes, queueRes, activeSessionsRes] =
      await Promise.all([
        query,
        supabase
          .from("gaming_pcs")
          .select("*")
          .order("sort_order", { ascending: true }),
        supabase
          .from("maintenance_blocks")
          .select("*, gaming_pcs(pc_name)")
          .gte("end_time", new Date(Date.now() - 86400000).toISOString())
          .order("start_time", { ascending: true }),
        supabase
          .from("booking_queue")
          .select("*, users(full_name, email, phone), gaming_pcs(pc_name)")
          .in("status", ["waiting", "notified"])
          .order("created_at", { ascending: true }),
        supabase
          .from("gaming_sessions")
          .select("*, gaming_pcs(pc_name), users(full_name, email)")
          .eq("session_status", "active")
          .gt("session_end", new Date().toISOString()),
      ]);

    const bookings = await Promise.all(
      (bookingsRes.data ?? []).map(async (b) => {
        let signedUrl: string | null = null;
        if (b.screenshot_url) {
          if (b.screenshot_url.startsWith("http")) {
            signedUrl = b.screenshot_url;
          } else {
            const { data: sData } = await supabase.storage
              .from(SCREENSHOT_BUCKET)
              .createSignedUrl(b.screenshot_url, 3600);
            signedUrl = sData?.signedUrl ?? null;
          }
        }
        const pcRel = b.gaming_pcs as { pc_name?: string } | null;
        const userRel = b.users as {
          full_name?: string;
          email?: string;
          phone?: string | null;
        } | null;
        return {
          ...b,
          pc_name: pcRel?.pc_name ?? "Rig-01",
          customer_name: userRel?.full_name ?? "Customer",
          customer_email: userRel?.email ?? "",
          customer_phone: userRel?.phone ?? null,
          screenshot_signed_url: signedUrl,
        };
      })
    );

    const todayNepal = new Date(Date.now() + NEPAL_OFFSET_MS)
      .toISOString()
      .slice(0, 10);

    return NextResponse.json({
      migration_required: false,
      today: todayNepal,
      bookings,
      pcs: pcsRes.data ?? [],
      maintenance_blocks: (maintRes.data ?? []).map((m) => ({
        ...m,
        pc_name: (m.gaming_pcs as { pc_name?: string } | null)?.pc_name ?? "Rig",
      })),
      queue: (queueRes.data ?? []).map((q) => ({
        ...q,
        customer_name:
          (q.users as { full_name?: string } | null)?.full_name ?? "Customer",
        customer_email: (q.users as { email?: string } | null)?.email ?? "",
        preferred_pc_name:
          (q.gaming_pcs as { pc_name?: string } | null)?.pc_name ?? "Any PC",
      })),
      active_sessions: (activeSessionsRes.data ?? []).map((gs) => ({
        ...gs,
        pc_name:
          (gs.gaming_pcs as { pc_name?: string } | null)?.pc_name ?? "Rig-01",
        customer_name:
          (gs.users as { full_name?: string } | null)?.full_name ?? "Player",
      })),
      settings,
    });
  } catch (err) {
    console.error("GET /api/admin/bookings error:", err);
    return NextResponse.json(
      { error: "Unable to load admin bookings." },
      { status: 500 }
    );
  }
}
