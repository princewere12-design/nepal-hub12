import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidUuid } from "@/lib/session-utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const createSchema = z.object({
  action: z.literal("create"),
  name: z.string().trim().min(1, "Package name is required.").max(80),
  duration_minutes: z.number().int().min(5).max(1440),
  price_npr: z.number().int().min(0).max(100000),
  is_active: z.boolean().optional().default(true),
  sort_order: z.number().int().min(0).max(999).optional().default(10),
});

const updateSchema = z.object({
  action: z.literal("update").optional(),
  id: z.string().refine(isValidUuid, "Invalid package ID."),
  name: z.string().trim().min(1, "Package name is required.").max(80),
  duration_minutes: z.number().int().min(5).max(1440),
  price_npr: z.number().int().min(0).max(100000),
  is_active: z.boolean(),
  sort_order: z.number().int().min(0).max(999),
});

const bulkSchema = z.union([createSchema, updateSchema]);

export async function POST(request: NextRequest) {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  try {
    const body = await request.json().catch(() => null);
    const parsed = bulkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid package data." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const payload = parsed.data;

    if (payload.action === "create") {
      const { data, error } = await supabase
        .from("packages")
        .insert({
          name: payload.name,
          duration_minutes: payload.duration_minutes,
          price_npr: payload.price_npr,
          is_active: payload.is_active,
          sort_order: payload.sort_order,
        })
        .select("*")
        .single();

      if (error) throw error;
      return NextResponse.json({ ok: true, package: data }, { status: 201 });
    }

    const { data, error } = await supabase
      .from("packages")
      .update({
        name: payload.name,
        duration_minutes: payload.duration_minutes,
        price_npr: payload.price_npr,
        is_active: payload.is_active,
        sort_order: payload.sort_order,
      })
      .eq("id", payload.id)
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ ok: true, package: data });
  } catch (error) {
    console.error("POST /api/admin/packages error:", error);
    return NextResponse.json(
      { error: "Failed to save package." },
      { status: 500 }
    );
  }
}
