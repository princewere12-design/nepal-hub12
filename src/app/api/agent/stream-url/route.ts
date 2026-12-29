import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyAgentSecret } from "@/lib/agent-auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidHttpsUrl } from "@/lib/session-utils";
import { isMissingRelationError } from "@/lib/bookings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  stream_url: z
    .string()
    .trim()
    .min(8, "stream_url is required.")
    .max(500)
    .refine(
      (url) => url.startsWith("https://") && isValidHttpsUrl(url),
      "stream_url must be a valid HTTPS URL."
    ),
});

export async function POST(request: NextRequest) {
  if (!process.env.AGENT_SECRET) {
    return NextResponse.json(
      { error: "AGENT_SECRET is not configured on the server." },
      { status: 500 }
    );
  }

  if (!verifyAgentSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid stream_url." },
      { status: 400 }
    );
  }

  try {
    const streamUrl = parsed.data.stream_url.replace(/\/$/, "");
    const supabase = getSupabaseAdmin();

    const { error } = await supabase
      .from("system_config")
      .update({ stream_url: streamUrl })
      .eq("id", 1);

    if (error) throw error;

    // Also keep Rig-01 in gaming_pcs synced if v2 migration has been applied
    try {
      const { error: pcErr } = await supabase
        .from("gaming_pcs")
        .update({ stream_url: streamUrl })
        .eq("pc_name", "Rig-01");
      if (pcErr && !isMissingRelationError(pcErr)) {
        console.warn("gaming_pcs stream_url sync warning:", pcErr.message);
      }
    } catch {
      // ignore before v2 migration
    }

    return NextResponse.json({ ok: true, stream_url: streamUrl });
  } catch (err) {
    console.error("POST /api/agent/stream-url error:", err);
    return NextResponse.json(
      { error: "Failed to save stream_url." },
      { status: 500 }
    );
  }
}
