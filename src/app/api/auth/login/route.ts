import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  attachUserCookie,
  createUserSessionToken,
  sanitizeUser,
  verifyPassword,
} from "@/lib/user-auth";
import { isMissingRelationError } from "@/lib/bookings";
import type { UserRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid login details." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const supabase = getSupabaseAdmin();

    const { data: user, error } = await supabase
      .from("users")
      .select(
        "id, full_name, display_name, email, phone, password_hash, avatar_url, google_user_id, role, show_activity_publicly, created_at"
      )
      .ilike("email", email)
      .maybeSingle();

    if (error) {
      if (isMissingRelationError(error)) {
        return NextResponse.json(
          {
            error:
              "Database migration v2 has not been run yet. Run supabase/migration_v2_saas.sql in Supabase SQL Editor.",
            migration_required: true,
          },
          { status: 503 }
        );
      }
      throw error;
    }

    if (!user) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    if (!user.password_hash) {
      return NextResponse.json(
        {
          error:
            "This account uses Google Sign-In. Click 'Continue with Google' or use Forgot Password to set a password.",
        },
        { status: 401 }
      );
    }

    if (!verifyPassword(parsed.data.password, user.password_hash)) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const safe = sanitizeUser(user as UserRow);
    const token = createUserSessionToken(safe.id, safe.role);
    const response = NextResponse.json({ user: safe });
    attachUserCookie(response, token);
    return response;
  } catch (error) {
    console.error("POST /api/auth/login error:", error);
    return NextResponse.json(
      { error: "Login failed. Please try again." },
      { status: 500 }
    );
  }
}
