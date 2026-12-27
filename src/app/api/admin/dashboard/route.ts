import { NextResponse } from "next/server";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin, SCREENSHOT_BUCKET } from "@/lib/supabase/admin";
import {
  computePcStatus,
  getHeartbeatAgeSeconds,
  getRemainingSeconds,
  getSystemConfig,
  isPcOnline,
  syncExpiredSessions,
} from "@/lib/session-utils";
import type {
  AdminDashboardResponse,
  AdminSessionView,
  PackageRow,
  SessionRow,
} from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function resolveSignedScreenshotUrl(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  rawPath: string | null
): Promise<string | null> {
  if (!rawPath) return null;
  if (rawPath.startsWith("https://") || rawPath.startsWith("http://")) {
    return rawPath;
  }
  const { data, error } = await supabase.storage
    .from(SCREENSHOT_BUCKET)
    .createSignedUrl(rawPath, 60 * 60); // valid for 1 hour
  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

export async function GET() {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  try {
    const supabase = getSupabaseAdmin();
    const config = await getSystemConfig(supabase);
    const { activeSession } = await syncExpiredSessions(supabase, config);

    const [packagesRes, pendingRes, recentRes] = await Promise.all([
      supabase
        .from("packages")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("sessions")
        .select("*")
        .eq("status", "pending")
        .order("created_at", { ascending: true }),
      supabase
        .from("sessions")
        .select("*")
        .in("status", ["completed", "force_stopped", "rejected"])
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    if (packagesRes.error) throw packagesRes.error;
    if (pendingRes.error) throw pendingRes.error;
    if (recentRes.error) throw recentRes.error;

    const packages = (packagesRes.data ?? []) as PackageRow[];
    const pkgMap = new Map(packages.map((p) => [p.id, p.name]));
    const nowMs = Date.now();

    const toAdminView = async (row: SessionRow): Promise<AdminSessionView> => ({
      ...row,
      package_name: pkgMap.get(row.package_id) ?? null,
      screenshot_signed_url: await resolveSignedScreenshotUrl(
        supabase,
        row.screenshot_url
      ),
      remaining_seconds:
        row.status === "active" ? getRemainingSeconds(row.end_time, nowMs) : 0,
    });

    const [pendingViews, recentViews, activeView] = await Promise.all([
      Promise.all(((pendingRes.data ?? []) as SessionRow[]).map(toAdminView)),
      Promise.all(((recentRes.data ?? []) as SessionRow[]).map(toAdminView)),
      activeSession ? toAdminView(activeSession) : Promise.resolve(null),
    ]);

    // Calculate simple same-day stats (UTC/server day or last 24h)
    const startOfDay = new Date(nowMs);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const startIso = startOfDay.toISOString();

    let todayRevenue = 0;
    let completedToday = 0;
    const paidStatuses = new Set(["active", "completed", "force_stopped"]);

    if (activeSession && activeSession.started_at && activeSession.started_at >= startIso) {
      todayRevenue += activeSession.amount_npr;
    }

    for (const s of (recentRes.data ?? []) as SessionRow[]) {
      if (paidStatuses.has(s.status) && (s.started_at ?? s.created_at) >= startIso) {
        todayRevenue += s.amount_npr;
        if (s.status === "completed" || s.status === "force_stopped") {
          completedToday += 1;
        }
      }
    }

    const online = isPcOnline(config.last_heartbeat_at, nowMs);
    const computedStatus = computePcStatus(
      config.last_heartbeat_at,
      Boolean(activeSession),
      nowMs
    );

    const payload: AdminDashboardResponse = {
      config,
      computed_pc_status: computedStatus,
      is_online: online,
      heartbeat_age_seconds: getHeartbeatAgeSeconds(
        config.last_heartbeat_at,
        nowMs
      ),
      active_session: activeView,
      pending_sessions: pendingViews,
      recent_sessions: recentViews,
      packages,
      stats: {
        pending_count: pendingViews.length,
        today_revenue_npr: todayRevenue,
        completed_today_count: completedToday,
      },
      server_time: new Date(nowMs).toISOString(),
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("GET /api/admin/dashboard error:", error);
    return NextResponse.json(
      { error: "Failed to load admin dashboard." },
      { status: 500 }
    );
  }
}
