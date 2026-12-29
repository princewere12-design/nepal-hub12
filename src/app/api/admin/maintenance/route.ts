import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidUuid } from "@/lib/session-utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const createSchema = z.object({
  action: z.literal("create"),
  pc_id: z.string().refine(isValidUuid),
  start_time: z.string().datetime(),
  end_time: z.string().datetime(),
  reason: z.string().trim().min(1).max(160).default("Scheduled Maintenance"),
});

const deleteSchema = z.object({
  action: z.literal("delete"),
  id: z.string().refine(isValidUuid),
});

const bodySchema = z.union([createSchema, deleteSchema]);

export async function POST(request: NextRequest) {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid maintenance request." },
      { status: 400 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    if (parsed.data.action === "delete") {
      await supabase
        .from("maintenance_blocks")
        .delete()
        .eq("id", parsed.data.id);
      return NextResponse.json({ ok: true });
    }

    if (Date.parse(parsed.data.end_time) <= Date.parse(parsed.data.start_time)) {
      return NextResponse.json(
        { error: "End time must be after start time." },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("maintenance_blocks")
      .insert({
        pc_id: parsed.data.pc_id,
        start_time: parsed.data.start_time,
        end_time: parsed.data.end_time,
        reason: parsed.data.reason,
      })
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ ok: true, block: data }, { status: 201 });
  } catch (err) {
    console.error("POST /api/admin/maintenance error:", err);
    return NextResponse.json(
      { error: "Failed to save maintenance block." },
      { status: 500 }
    );
  }
}
