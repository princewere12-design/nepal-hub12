import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  attachUserCookie,
  createUserSessionToken,
  hashPassword,
  sanitizeUser,
} from "@/lib/user-auth";
import { isMissingRelationError } from "@/lib/bookings";
import { createNotification } from "@/lib/notifications";
import type { UserRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const registerSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name.").max(100),
  email: z.string().trim().email("Enter a valid email address.").max(150),
  phone: z
    .string()
    .trim()
    .max(30)
    .optional()
    .transform((v) => v || null),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(128),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const displayName = parsed.data.full_name.split(/\s+/)[0] || "Gamer";
    const supabase = getSupabaseAdmin();

    const { data: existing, error: findErr } = await supabase
      .from("users")
      .select("id")
      .ilike("email", email)
      .maybeSingle();

    if (findErr) {
      if (isMissingRelationError(findErr)) {
        return NextResponse.json(
          {
            error:
              "Database migration v2 has not been run yet. Run supabase/migration_v2_saas.sql in Supabase SQL Editor.",
            migration_required: true,
          },
          { status: 503 }
        );
      }
      throw findErr;
    }

    if (existing) {
      return NextResponse.json(
        {
          error:
            "An account with this email already exists. Please log in or use Google Sign-In.",
        },
        { status: 409 }
      );
    }

    const { data: user, error: insertErr } = await supabase
      .from("users")
      .insert({
        full_name: parsed.data.full_name,
        display_name: displayName,
        email,
        phone: parsed.data.phone,
        password_hash: hashPassword(parsed.data.password),
        role: "customer",
        show_activity_publicly: true,
      })
      .select(
        "id, full_name, display_name, email, phone, avatar_url, google_user_id, role, show_activity_publicly, created_at"
      )
      .single();

    if (insertErr) {
      if ((insertErr as { code?: string }).code === "23505") {
        return NextResponse.json(
          { error: "An account with this email already exists." },
          { status: 409 }
        );
      }
      throw insertErr;
    }

    const safe = sanitizeUser(user as UserRow);
    await createNotification({
      userId: safe.id,
      title: "Welcome to CloudRig.np!",
      message:
        "Your account is ready. You can now check live rigs, join the queue, and pre-book gaming time.",
      type: "info",
      link: "/book",
      email: safe.email,
    });

    const token = createUserSessionToken(safe.id, safe.role);
    const response = NextResponse.json({ user: safe }, { status: 201 });
    attachUserCookie(response, token);
    return response;
  } catch (error) {
    console.error("POST /api/auth/register error:", error);
    return NextResponse.json(
      { error: "Could not create account." },
      { status: 500 }
    );
  }
}
