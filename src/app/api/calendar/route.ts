import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/user-auth";
import {
  formatNepalTimeLabel,
  getBookingSettings,
  getNepalTodayDateStr,
  isMissingRelationError,
  nepalLocalToUtc,
  rangesOverlap,
  runBookingMaintenance,
} from "@/lib/bookings";
import type { CalendarSlotItem, GamingPcRow, PackageRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const probe = await supabase.from("gaming_pcs").select("id").limit(1);
    if (probe.error && isMissingRelationError(probe.error)) {
      return NextResponse.json(
        {
          error:
            "Database migration v2 has not been run yet. Run supabase/migration_v2_saas.sql in Supabase SQL Editor.",
          migration_required: true,
        },
        { status: 503 }
      );
    }

    await runBookingMaintenance(supabase);
    const currentUser = await getCurrentUser();
    const settings = await getBookingSettings(supabase);

    const { searchParams } = new URL(request.url);
    const dateParam = searchParams.get("date") || getNepalTodayDateStr();
    const durationParam = Math.min(
      720,
      Math.max(15, Number(searchParams.get("duration") || 60))
    );
    const pcIdParam = searchParams.get("pc_id") || "";
    const gameParam = (searchParams.get("game") || "").trim().toLowerCase();
    const mode = searchParams.get("mode") || "day"; // day | week | month

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      return NextResponse.json(
        { error: "Invalid date format (expected YYYY-MM-DD)." },
        { status: 400 }
      );
    }

    const [pcsRes, pkgRes] = await Promise.all([
      supabase
        .from("gaming_pcs")
        .select(
          "id, pc_name, specifications, status, supported_games, is_active, last_heartbeat_at, sort_order"
        )
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      supabase
        .from("packages")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
    ]);

    const allPcs = (pcsRes.data ?? []) as GamingPcRow[];
    const compatiblePcs = allPcs.filter((pc) => {
      if (pcIdParam && pc.id !== pcIdParam) return false;
      if (gameParam) {
        const list = (pc.supported_games ?? []).map((g) => g.toLowerCase());
        if (list.length > 0 && !list.some((g) => g.includes(gameParam))) {
          return false;
        }
      }
      return true;
    });

    // Determine window range for DB fetch
    const [yr, mo, dy] = dateParam.split("-").map(Number);
    let rangeStartDate = dateParam;
    let rangeEndDate = dateParam;

    if (mode === "week") {
      rangeStartDate = dateParam;
      const endD = new Date(Date.UTC(yr, mo - 1, dy + 6));
      rangeEndDate = endD.toISOString().slice(0, 10);
    } else if (mode === "month") {
      rangeStartDate = `${yr}-${String(mo).padStart(2, "0")}-01`;
      const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
      rangeEndDate = `${yr}-${String(mo).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    }

    const windowStartIso = nepalLocalToUtc(rangeStartDate, 0, 0).toISOString();
    const windowEndIso = nepalLocalToUtc(rangeEndDate, 23, 59).toISOString();

    const [bookingsRes, maintRes] = await Promise.all([
      supabase
        .from("bookings")
        .select(
          "id, user_id, pc_id, booking_date, start_time, end_time, booking_status, booking_reference"
        )
        .in("booking_status", ["pending", "confirmed", "active"])
        .lt("start_time", windowEndIso)
        .gt("end_time", windowStartIso),
      supabase
        .from("maintenance_blocks")
        .select("id, pc_id, start_time, end_time, reason")
        .lt("start_time", windowEndIso)
        .gt("end_time", windowStartIso),
    ]);

    const bookings = bookingsRes.data ?? [];
    const maints = maintRes.data ?? [];
    const nowMs = Date.now();
    const interval = settings.slot_interval_minutes || 30;

    const buildSlotsForDate = (targetDate: string): CalendarSlotItem[] => {
      const slots: CalendarSlotItem[] = [];
      for (let h = settings.open_hour; h < settings.close_hour; h++) {
        for (let m = 0; m < 60; m += interval) {
          const slotStart = nepalLocalToUtc(targetDate, h, m);
          const slotStartMs = slotStart.getTime();
          const slotEndMs = slotStartMs + durationParam * 60 * 1000;
          const closingMs = nepalLocalToUtc(
            targetDate,
            settings.close_hour,
            0
          ).getTime();

          if (slotEndMs > closingMs) continue;

          const isPast = slotStartMs <= nowMs - 2 * 60 * 1000;
          if (compatiblePcs.length === 0 || isPast) {
            slots.push({
              start_time: slotStart.toISOString(),
              end_time: new Date(slotEndMs).toISOString(),
              label: formatNepalTimeLabel(slotStart),
              state: "unavailable",
              available_pc_ids: [],
            });
            continue;
          }

          const availablePcIds: string[] = [];
          let myBooking: { id: string; ref: string; status: string } | null = null;
          let hasPending = false;
          let hasMaintenance = false;

          for (const pc of compatiblePcs) {
            if (pc.status === "maintenance") {
              hasMaintenance = true;
              continue;
            }

            const maintHit = maints.some(
              (mb) =>
                mb.pc_id === pc.id &&
                rangesOverlap(
                  slotStartMs,
                  slotEndMs,
                  Date.parse(mb.start_time),
                  Date.parse(mb.end_time)
                )
            );
            if (maintHit) {
              hasMaintenance = true;
              continue;
            }

            const overlapping = bookings.filter(
              (b) =>
                b.pc_id === pc.id &&
                rangesOverlap(
                  slotStartMs,
                  slotEndMs,
                  Date.parse(b.start_time),
                  Date.parse(b.end_time)
                )
            );

            if (overlapping.length === 0) {
              availablePcIds.push(pc.id);
            } else {
              for (const b of overlapping) {
                if (currentUser && b.user_id === currentUser.id) {
                  myBooking = {
                    id: b.id,
                    ref: b.booking_reference,
                    status: b.booking_status,
                  };
                }
                if (b.booking_status === "pending") {
                  hasPending = true;
                }
              }
            }
          }

          let state: CalendarSlotItem["state"] = "available";
          if (myBooking) {
            state = myBooking.status === "pending" ? "pending" : "mine";
          } else if (availablePcIds.length > 0) {
            state = "available";
          } else if (hasPending) {
            state = "pending";
          } else if (hasMaintenance) {
            state = "unavailable";
          } else {
            state = "booked";
          }

          slots.push({
            start_time: slotStart.toISOString(),
            end_time: new Date(slotEndMs).toISOString(),
            label: formatNepalTimeLabel(slotStart),
            state,
            available_pc_ids: availablePcIds,
            booking_id: myBooking?.id ?? null,
            booking_reference: myBooking?.ref ?? null,
          });
        }
      }
      return slots;
    };

    const days: Record<
      string,
      {
        date: string;
        available_count: number;
        booked_count: number;
        pending_count: number;
        mine_count: number;
        slots?: CalendarSlotItem[];
      }
    > = {};

    const startD = new Date(`${rangeStartDate}T00:00:00Z`);
    const endD = new Date(`${rangeEndDate}T00:00:00Z`);
    for (
      let cursor = new Date(startD);
      cursor <= endD;
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    ) {
      const ds = cursor.toISOString().slice(0, 10);
      const daySlots = buildSlotsForDate(ds);
      days[ds] = {
        date: ds,
        available_count: daySlots.filter((s) => s.state === "available").length,
        booked_count: daySlots.filter((s) => s.state === "booked").length,
        pending_count: daySlots.filter((s) => s.state === "pending").length,
        mine_count: daySlots.filter((s) => s.state === "mine").length,
        ...(mode !== "month" ? { slots: daySlots } : {}),
      };
    }

    return NextResponse.json(
      {
        migration_required: false,
        date: dateParam,
        mode,
        duration_minutes: durationParam,
        settings,
        pcs: allPcs.map(({ stream_url: _hidden, ...rest }) => {
          void _hidden;
          return rest;
        }),
        packages: (pkgRes.data ?? []) as PackageRow[],
        slots: days[dateParam]?.slots ?? buildSlotsForDate(dateParam),
        days,
        server_time: new Date(nowMs).toISOString(),
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("GET /api/calendar error:", error);
    return NextResponse.json(
      { error: "Unable to load calendar availability." },
      { status: 500 }
    );
  }
}
