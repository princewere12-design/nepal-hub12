import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  computePcStatus,
  getRemainingSeconds,
  getSystemConfig,
  isPcOnline,
  syncExpiredSessions,
} from "@/lib/session-utils";
import type { PackageRow, PublicStatusResponse } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const config = await getSystemConfig(supabase);
    const { activeSession } = await syncExpiredSessions(supabase, config);

    const { data: packagesData, error: pkgErr } = await supabase
      .from("packages")
      .select("id, name, duration_minutes, price_npr, is_active, sort_order")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (pkgErr) {
      console.error("Failed to fetch packages:", pkgErr);
      return NextResponse.json(
        { error: "Unable to load packages" },
        { status: 500 }
      );
    }

    const nowMs = Date.now();
    const online = isPcOnline(config.last_heartbeat_at, nowMs);
    const pcStatus = computePcStatus(
      config.last_heartbeat_at,
      Boolean(activeSession),
      nowMs
    );

    const remainingSeconds = activeSession
      ? getRemainingSeconds(activeSession.end_time, nowMs)
      : 0;

    // Public response intentionally excludes stream_url, player details, and secrets
    const payload: PublicStatusResponse = {
      pc_status: pcStatus,
      is_online: online,
      remaining_seconds: remainingSeconds,
      end_time: activeSession ? activeSession.end_time : null,
      qr_image_url: config.qr_image_url?.trim() || "/qr.jpg",
      packages: (packagesData ?? []) as PackageRow[],
      server_time: new Date(nowMs).toISOString(),
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("GET /api/status error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
