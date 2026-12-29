import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getCurrentUser, sanitizeUser } from "@/lib/user-auth";
import type { UserRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const profileSchema = z.object({
  full_name: z.string().trim().min(2).max(100).optional(),
  display_name: z.string().trim().min(2).max(40).optional(),
  phone: z
    .string()
    .trim()
    .max(30)
    .nullable()
    .optional(),
  show_activity_publicly: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = profileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid profile data." },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (parsed.data.full_name !== undefined) {
      updates.full_name = parsed.data.full_name;
    }
    if (parsed.data.display_name !== undefined) {
      updates.display_name = parsed.data.display_name;
    }
    if (parsed.data.phone !== undefined) {
      updates.phone = parsed.data.phone || null;
    }
    if (parsed.data.show_activity_publicly !== undefined) {
      updates.show_activity_publicly = parsed.data.show_activity_publicly;
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("users")
      .update(updates)
      .eq("id", user.id)
      .select(
        "id, full_name, display_name, email, phone, avatar_url, google_user_id, role, show_activity_publicly, created_at"
      )
      .single();

    if (error) throw error;
    return NextResponse.json({ user: sanitizeUser(data as UserRow) });
  } catch (error) {
    console.error("POST /api/auth/profile error:", error);
    return NextResponse.json(
      { error: "Failed to update profile." },
      { status: 500 }
    );
  }
}
