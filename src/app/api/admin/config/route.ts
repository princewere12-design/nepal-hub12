import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidHttpsUrl, isValidImageUrl } from "@/lib/session-utils";
import { isMissingRelationError } from "@/lib/bookings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const configSchema = z.object({
  stream_url: z
    .string()
    .trim()
    .max(500)
    .refine(
      isValidHttpsUrl,
      "Stream URL must be empty or a valid HTTPS URL (e.g. https://play.yourdomain.com)."
    ),
  qr_image_url: z
    .string()
    .trim()
    .max(1000)
    .refine(
      isValidImageUrl,
      "QR Image URL must be empty, a relative path, or a valid HTTP(S) URL."
    ),
});

export async function POST(request: NextRequest) {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  try {
    const body = await request.json().catch(() => null);
    const parsed = configSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid settings." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("system_config")
      .upsert(
        {
          id: 1,
          stream_url: parsed.data.stream_url,
          qr_image_url: parsed.data.qr_image_url,
        },
        { onConflict: "id" }
      )
      .select("*")
      .single();

    if (error) throw error;

    // Keep Rig-01 in gaming_pcs synced with system_config.stream_url
    if (parsed.data.stream_url) {
      try {
        const { error: pcErr } = await supabase
          .from("gaming_pcs")
          .update({ stream_url: parsed.data.stream_url.replace(/\/$/, "") })
          .eq("pc_name", "Rig-01");
        if (pcErr && !isMissingRelationError(pcErr)) {
          console.warn("gaming_pcs stream_url sync warning:", pcErr.message);
        }
      } catch {
        // ignore before v2 migration
      }
    }

    return NextResponse.json({ ok: true, config: data });
  } catch (error) {
    console.error("POST /api/admin/config error:", error);
    return NextResponse.json(
      { error: "Failed to save configuration." },
      { status: 500 }
    );
  }
}
