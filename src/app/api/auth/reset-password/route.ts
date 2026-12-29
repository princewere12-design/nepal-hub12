import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { hashPassword, hashResetToken } from "@/lib/user-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  token: z.string().trim().min(16, "Invalid reset token."),
  password: z.string().min(6, "Password must be at least 6 characters.").max(128),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 }
      );
    }

    const tokenHash = hashResetToken(parsed.data.token);
    const nowIso = new Date().toISOString();
    const supabase = getSupabaseAdmin();

    const { data: resetRow } = await supabase
      .from("password_resets")
      .select("id, user_id, expires_at, used_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (
      !resetRow ||
      resetRow.used_at ||
      Date.parse(resetRow.expires_at) <= Date.now()
    ) {
      return NextResponse.json(
        { error: "This reset link is invalid or has expired." },
        { status: 400 }
      );
    }

    const { error: updErr } = await supabase
      .from("users")
      .update({
        password_hash: hashPassword(parsed.data.password),
        updated_at: nowIso,
      })
      .eq("id", resetRow.user_id);

    if (updErr) throw updErr;

    await supabase
      .from("password_resets")
      .update({ used_at: nowIso })
      .eq("id", resetRow.id);

    return NextResponse.json({
      ok: true,
      message: "Password updated! You can now sign in with your new password.",
    });
  } catch (error) {
    console.error("POST /api/auth/reset-password error:", error);
    return NextResponse.json(
      { error: "Could not reset password." },
      { status: 500 }
    );
  }
}
