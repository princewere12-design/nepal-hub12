import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { probeStreamUrl } from "@/lib/stream-probe";
import { isValidHttpsUrl } from "@/lib/session-utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  stream_url: z
    .string()
    .trim()
    .max(500)
    .refine(isValidHttpsUrl, "Enter a valid HTTPS URL to test."),
});

export async function POST(request: NextRequest) {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  try {
    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid URL." },
        { status: 400 }
      );
    }

    const result = await probeStreamUrl(parsed.data.stream_url);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("POST /api/admin/stream-check error:", error);
    return NextResponse.json(
      { error: "Stream check failed." },
      { status: 500 }
    );
  }
}
