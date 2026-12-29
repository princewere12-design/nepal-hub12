import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminResponse } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isValidHttpsUrl, isValidUuid } from "@/lib/session-utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const pcSchema = z.object({
  action: z.enum(["create", "update"]),
  id: z.string().refine(isValidUuid).optional(),
  pc_name: z.string().trim().min(1).max(60),
  cpu: z.string().trim().max(80).optional(),
  gpu: z.string().trim().max(80).optional(),
  ram: z.string().trim().max(80).optional(),
  display: z.string().trim().max(80).optional(),
  os: z.string().trim().max(80).optional(),
  supported_games: z.array(z.string().trim().min(1)).default(["VODKA Game"]),
  stream_url: z.string().trim().max(500).refine(isValidHttpsUrl, "Must be HTTPS URL.").default(""),
  status: z
    .enum(["available", "playing", "reserved", "offline", "maintenance"])
    .default("offline"),
  is_active: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(999).default(1),
});

export async function POST(request: NextRequest) {
  const unauthorized = await requireAdminResponse();
  if (unauthorized) return unauthorized;

  const body = await request.json().catch(() => null);
  const parsed = pcSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid PC data." },
      { status: 400 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const d = parsed.data;
    const specs = {
      ...(d.cpu ? { cpu: d.cpu } : {}),
      ...(d.gpu ? { gpu: d.gpu } : {}),
      ...(d.ram ? { ram: d.ram } : {}),
      ...(d.display ? { display: d.display } : {}),
      ...(d.os ? { os: d.os } : {}),
    };

    if (d.action === "create") {
      const { data, error } = await supabase
        .from("gaming_pcs")
        .insert({
          pc_name: d.pc_name,
          specifications: specs,
          supported_games: d.supported_games,
          stream_url: d.stream_url,
          status: d.status,
          is_active: d.is_active,
          sort_order: d.sort_order,
        })
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ ok: true, pc: data }, { status: 201 });
    }

    if (!d.id) {
      return NextResponse.json({ error: "PC id is required." }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("gaming_pcs")
      .update({
        pc_name: d.pc_name,
        specifications: specs,
        supported_games: d.supported_games,
        stream_url: d.stream_url,
        status: d.status,
        is_active: d.is_active,
        sort_order: d.sort_order,
      })
      .eq("id", d.id)
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ ok: true, pc: data });
  } catch (err) {
    console.error("POST /api/admin/pcs error:", err);
    return NextResponse.json(
      { error: "Failed to save gaming PC." },
      { status: 500 }
    );
  }
}
