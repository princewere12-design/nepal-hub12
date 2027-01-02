import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  getHeartbeatAgeSeconds,
  getSystemConfig,
  isPcOnline,
} from "@/lib/session-utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

// Pre-generated pseudo-random 64 KB block so download speed tests aren't distorted by gzip/brotli
const CHUNK_SIZE = 65536;
const RANDOM_CHUNK = new Uint8Array(CHUNK_SIZE);
let seed = 0x9e3779b9;
for (let i = 0; i < CHUNK_SIZE; i++) {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  RANDOM_CHUNK[i] = seed & 0xff;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") || "ping";

  // 1. Lightweight zero-DB ping sample (measures real HTTP round-trip latency)
  if (mode === "ping") {
    return NextResponse.json(
      { ok: true, ts: Date.now() },
      { headers: NO_STORE_HEADERS }
    );
  }

  // 2. Host console readiness check (safe public info only — no URLs or secrets)
  if (mode === "host") {
    try {
      const supabase = getSupabaseAdmin();
      const config = await getSystemConfig(supabase);
      const nowMs = Date.now();
      const online = isPcOnline(config.last_heartbeat_at, nowMs);
      const heartbeatAge = getHeartbeatAgeSeconds(config.last_heartbeat_at, nowMs);
      return NextResponse.json(
        {
          ok: true,
          online,
          heartbeat_age_seconds: heartbeatAge,
          has_stream: Boolean(config.stream_url?.trim()),
          region: process.env.VERCEL_REGION || "edge",
        },
        { headers: NO_STORE_HEADERS }
      );
    } catch {
      return NextResponse.json(
        {
          ok: false,
          online: false,
          heartbeat_age_seconds: null,
          has_stream: false,
          region: process.env.VERCEL_REGION || "edge",
        },
        { headers: NO_STORE_HEADERS }
      );
    }
  }

  // 3. Real download throughput stream (capped 64 KB – 4096 KB)
  if (mode === "download") {
    const requestedKb = Number(searchParams.get("size") || "2048");
    const safeKb = Number.isFinite(requestedKb)
      ? Math.max(64, Math.min(4096, Math.round(requestedKb)))
      : 2048;
    const totalBytes = safeKb * 1024;

    const stream = new ReadableStream({
      start(controller) {
        let sent = 0;
        while (sent < totalBytes) {
          const remaining = totalBytes - sent;
          if (remaining >= CHUNK_SIZE) {
            controller.enqueue(RANDOM_CHUNK);
            sent += CHUNK_SIZE;
          } else {
            controller.enqueue(RANDOM_CHUNK.subarray(0, remaining));
            sent += remaining;
          }
        }
        controller.close();
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        "Content-Type": "application/octet-stream",
        "Content-Length": String(totalBytes),
        "Content-Encoding": "identity",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  return NextResponse.json(
    { error: "Invalid speedtest mode." },
    { status: 400, headers: NO_STORE_HEADERS }
  );
}
