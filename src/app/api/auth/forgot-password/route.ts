import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getAppBaseUrl, hashResetToken } from "@/lib/user-auth";
import { sendOptionalEmail } from "@/lib/notifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid email." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const supabase = getSupabaseAdmin();

    const { data: user } = await supabase
      .from("users")
      .select("id, email, full_name")
      .ilike("email", email)
      .maybeSingle();

    if (user) {
      const rawToken = crypto.randomBytes(24).toString("hex");
      const tokenHash = hashResetToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      await supabase.from("password_resets").insert({
        user_id: user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      });

      const resetUrl = `${getAppBaseUrl(request.url)}/login?mode=reset&token=${rawToken}`;
      const sent = await sendOptionalEmail({
        to: user.email,
        subject: "CloudRig.np — Reset Your Password",
        text: `Hi ${user.full_name},\n\nClick this link to reset your password (valid for 1 hour):\n${resetUrl}\n\nIf you didn't request this, ignore this email.`,
      });

      if (!sent) {
        return NextResponse.json({
          ok: true,
          message:
            "Password reset generated. Email delivery (RESEND_API_KEY) is not configured yet — ask admin for your reset link or configure Resend in Vercel.",
        });
      }
    }

    // Always return generic success message to prevent email enumeration
    return NextResponse.json({
      ok: true,
      message:
        "If an account exists with that email, a password reset link has been sent.",
    });
  } catch (error) {
    console.error("POST /api/auth/forgot-password error:", error);
    return NextResponse.json(
      { error: "Unable to process password reset request." },
      { status: 500 }
    );
  }
}
