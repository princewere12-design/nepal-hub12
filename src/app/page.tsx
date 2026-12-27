import { CustomerBookingApp } from "@/components/CustomerBookingApp";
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

async function loadInitialStatus(): Promise<PublicStatusResponse | null> {
  try {
    const supabase = getSupabaseAdmin();
    const config = await getSystemConfig(supabase);
    const { activeSession } = await syncExpiredSessions(supabase, config);

    const { data: packagesData } = await supabase
      .from("packages")
      .select("id, name, duration_minutes, price_npr, is_active, sort_order")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    const nowMs = Date.now();
    return {
      pc_status: computePcStatus(
        config.last_heartbeat_at,
        Boolean(activeSession),
        nowMs
      ),
      is_online: isPcOnline(config.last_heartbeat_at, nowMs),
      remaining_seconds: activeSession
        ? getRemainingSeconds(activeSession.end_time, nowMs)
        : 0,
      end_time: activeSession ? activeSession.end_time : null,
      qr_image_url: config.qr_image_url?.trim() || "/qr.jpg",
      packages: (packagesData ?? []) as PackageRow[],
      server_time: new Date(nowMs).toISOString(),
    };
  } catch {
    // Allow graceful client render when env vars aren't configured yet (e.g. build/preview)
    return null;
  }
}

export default async function HomePage() {
  const initialData = await loadInitialStatus();
  return <CustomerBookingApp initialData={initialData} />;
}
