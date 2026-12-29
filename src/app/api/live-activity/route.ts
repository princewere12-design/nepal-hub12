import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getRemainingSeconds, getSystemConfig, isPcOnline, syncExpiredSessions } from "@/lib/session-utils";
import { isMissingRelationError, runBookingMaintenance } from "@/lib/bookings";
import type {
  GamingPcRow,
  LiveActivityItem,
  LiveActivityResponse,
  PublicGamingPc,
} from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Check if v2 tables exist gracefully
    const probe = await supabase
      .from("gaming_pcs")
      .select("id")
      .limit(1);

    if (probe.error && isMissingRelationError(probe.error)) {
      const config = await getSystemConfig(supabase);
      const { activeSession } = await syncExpiredSessions(supabase, config);
      const online = isPcOnline(config.last_heartbeat_at, nowMs);

      const fallbackPc: PublicGamingPc = {
        id: "legacy-rig-01",
        pc_name: "Rig-01",
        specifications: { display: "1080p 60fps WebRTC", os: "Windows 11" },
        status: activeSession ? "playing" : online ? "available" : "offline",
        supported_games: ["VODKA Game"],
        is_online: online,
        remaining_seconds: activeSession
          ? getRemainingSeconds(activeSession.end_time, nowMs)
          : 0,
        current_player_label: activeSession ? "Active Player" : null,
        current_game: activeSession ? "VODKA Game" : null,
      };

      const activePlayers: LiveActivityItem[] = activeSession
        ? [
            {
              id: activeSession.id,
              player_label: "Active Player",
              game_name: "VODKA Game",
              pc_name: "Rig-01",
              status: "playing",
              remaining_seconds: getRemainingSeconds(activeSession.end_time, nowMs),
              session_end: activeSession.end_time ?? nowIso,
            },
          ]
        : [];

      const resp: LiveActivityResponse = {
        migration_required: true,
        active_players: activePlayers,
        pcs: [fallbackPc],
        summary: {
          available_pcs: fallbackPc.status === "available" ? 1 : 0,
          total_pcs: 1,
          total_active_sessions: activePlayers.length,
          waiting_customers: 0,
          upcoming_bookings: 0,
        },
        server_time: nowIso,
      };
      return NextResponse.json(resp, {
        headers: { "Cache-Control": "no-store, max-age=0" },
      });
    }

    await runBookingMaintenance(supabase);

    const [pcsRes, activeRes, queueRes, upcomingRes, legacyConfig] =
      await Promise.all([
        supabase
          .from("gaming_pcs")
          .select(
            "id, pc_name, specifications, status, supported_games, is_active, last_heartbeat_at, sort_order"
          )
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        supabase
          .from("gaming_sessions")
          .select(
            "id, pc_id, game_name, session_end, user_id, users(display_name, full_name, show_activity_publicly)"
          )
          .eq("session_status", "active")
          .gt("session_end", nowIso),
        supabase
          .from("booking_queue")
          .select("id", { count: "exact", head: true })
          .in("status", ["waiting", "notified"]),
        supabase
          .from("bookings")
          .select("id", { count: "exact", head: true })
          .in("booking_status", ["confirmed"])
          .gt("start_time", nowIso),
        getSystemConfig(supabase),
      ]);

    const { activeSession: legacyActive } = await syncExpiredSessions(
      supabase,
      legacyConfig
    );

    const pcs = (pcsRes.data ?? []) as GamingPcRow[];
    const pcNameById = new Map(pcs.map((p) => [p.id, p.pc_name]));

    const activePlayers: LiveActivityItem[] = [];
    const sessionByPc = new Map<string, LiveActivityItem>();

    for (const gs of activeRes.data ?? []) {
      const userRel = gs.users as
        | {
            display_name?: string;
            full_name?: string;
            show_activity_publicly?: boolean;
          }
        | {
            display_name?: string;
            full_name?: string;
            show_activity_publicly?: boolean;
          }[]
        | null;
      const u = Array.isArray(userRel) ? userRel[0] : userRel;

      // Privacy respect: never expose email/phone; anonymize when user opted out
      let playerLabel = "Anonymous Gamer";
      if (u && u.show_activity_publicly !== false) {
        playerLabel =
          u.display_name?.trim() ||
          u.full_name?.trim().split(/\s+/)[0] ||
          "Gamer";
      }

      const item: LiveActivityItem = {
        id: gs.id,
        player_label: playerLabel,
        game_name: gs.game_name || "VODKA Game",
        pc_name: pcNameById.get(gs.pc_id) ?? "Rig-01",
        status: "playing",
        remaining_seconds: getRemainingSeconds(gs.session_end, nowMs),
        session_end: gs.session_end,
      };
      activePlayers.push(item);
      sessionByPc.set(gs.pc_id, item);
    }

    // Include real legacy active session on Rig-01 if not already represented
    if (legacyActive) {
      const primaryPc = pcs.find((p) => p.pc_name === "Rig-01") ?? pcs[0];
      if (primaryPc && !sessionByPc.has(primaryPc.id)) {
        const legacyItem: LiveActivityItem = {
          id: legacyActive.id,
          player_label: legacyActive.player_name.split(/\s+/)[0] || "Gamer",
          game_name: "VODKA Game",
          pc_name: primaryPc.pc_name,
          status: "playing",
          remaining_seconds: getRemainingSeconds(legacyActive.end_time, nowMs),
          session_end: legacyActive.end_time ?? nowIso,
        };
        activePlayers.push(legacyItem);
        sessionByPc.set(primaryPc.id, legacyItem);
      }
    }

    const publicPcs: PublicGamingPc[] = pcs.map((pc) => {
      const live = sessionByPc.get(pc.id);
      const isPrimary = pc.pc_name === "Rig-01" || pc.sort_order === 1;
      const heartbeat = isPrimary
        ? legacyConfig.last_heartbeat_at ?? pc.last_heartbeat_at
        : pc.last_heartbeat_at;
      const online = isPcOnline(heartbeat, nowMs);

      return {
        id: pc.id,
        pc_name: pc.pc_name,
        specifications: pc.specifications ?? {},
        status: live ? "playing" : pc.status,
        supported_games: pc.supported_games ?? [],
        is_online: online,
        remaining_seconds: live ? live.remaining_seconds : 0,
        current_player_label: live ? live.player_label : null,
        current_game: live ? live.game_name : null,
      };
    });

    const resp: LiveActivityResponse = {
      migration_required: false,
      active_players: activePlayers,
      pcs: publicPcs,
      summary: {
        available_pcs: publicPcs.filter((p) => p.status === "available").length,
        total_pcs: publicPcs.length,
        total_active_sessions: activePlayers.length,
        waiting_customers: queueRes.count ?? 0,
        upcoming_bookings: upcomingRes.count ?? 0,
      },
      server_time: nowIso,
    };

    return NextResponse.json(resp, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("GET /api/live-activity error:", error);
    return NextResponse.json(
      { error: "Unable to load live gaming activity." },
      { status: 500 }
    );
  }
}
