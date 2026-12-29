import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  attachUserCookie,
  createUserSessionToken,
  getAppBaseUrl,
  isGoogleOAuthConfigured,
  OAUTH_STATE_COOKIE_NAME,
  sanitizeRedirectPath,
} from "@/lib/user-auth";
import { createNotification } from "@/lib/notifications";
import type { UserRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface GoogleTokenResponse {
  access_token?: string;
  id_token?: string;
  error?: string;
}

interface GoogleUserInfo {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  picture?: string;
}

export async function GET(request: NextRequest) {
  const baseUrl = getAppBaseUrl(request.url);
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(`${baseUrl}/login?error=google_not_configured`);
  }

  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const oauthError = searchParams.get("error");
  const storedState = request.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;

  const failRedirect = (reason: string) => {
    const res = NextResponse.redirect(
      `${baseUrl}/login?error=${encodeURIComponent(reason)}`
    );
    res.cookies.set(OAUTH_STATE_COOKIE_NAME, "", { path: "/", maxAge: 0 });
    return res;
  };

  if (oauthError) return failRedirect("google_cancelled");
  if (!code || !state || !storedState) return failRedirect("invalid_oauth_state");

  // Constant-time CSRF state check
  const a = Buffer.from(state, "utf8");
  const b = Buffer.from(storedState, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return failRedirect("invalid_oauth_state");
  }

  let parsedState: {
    mode?: "login" | "link";
    next?: string;
    linkUserId?: string | null;
  };
  try {
    parsedState = JSON.parse(Buffer.from(state, "base64url").toString("utf8"));
  } catch {
    return failRedirect("invalid_oauth_state");
  }

  try {
    // 1. Exchange authorization code server-side (GOOGLE_CLIENT_SECRET never leaves server)
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
        client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
        redirect_uri: `${baseUrl}/api/auth/google/callback`,
        grant_type: "authorization_code",
      }),
    });

    const tokens = (await tokenRes.json()) as GoogleTokenResponse;
    if (!tokenRes.ok || !tokens.access_token) {
      console.error("Google token exchange failed:", tokens.error);
      return failRedirect("google_token_failed");
    }

    // 2. Fetch verified profile from Google OIDC userinfo endpoint
    const profileRes = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      }
    );
    const profile = (await profileRes.json()) as GoogleUserInfo;
    if (!profileRes.ok || !profile.sub || !profile.email) {
      return failRedirect("google_profile_failed");
    }

    const email = profile.email.toLowerCase();
    const googleId = profile.sub;
    const fullName = profile.name?.trim() || email.split("@")[0];
    const displayName = profile.given_name?.trim() || fullName.split(/\s+/)[0];
    const avatarUrl = profile.picture || null;

    const supabase = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    // 3. Explicit account linking flow from authenticated /dashboard
    if (parsedState.mode === "link" && parsedState.linkUserId) {
      const { data: existingGoogleOwner } = await supabase
        .from("users")
        .select("id")
        .eq("google_user_id", googleId)
        .maybeSingle();

      if (
        existingGoogleOwner &&
        existingGoogleOwner.id !== parsedState.linkUserId
      ) {
        return NextResponse.redirect(
          `${baseUrl}/dashboard?error=google_already_linked`
        );
      }

      await supabase
        .from("users")
        .update({
          google_user_id: googleId,
          avatar_url: avatarUrl,
          updated_at: nowIso,
        })
        .eq("id", parsedState.linkUserId);

      const res = NextResponse.redirect(`${baseUrl}/dashboard?linked=google`);
      res.cookies.set(OAUTH_STATE_COOKIE_NAME, "", { path: "/", maxAge: 0 });
      return res;
    }

    // 4. Lookup by google_user_id first, then by email (prevents duplicates & links seamlessly)
    let targetUser: UserRow | null = null;

    const { data: byGoogle } = await supabase
      .from("users")
      .select("*")
      .eq("google_user_id", googleId)
      .maybeSingle();

    if (byGoogle) {
      targetUser = byGoogle as UserRow;
      await supabase
        .from("users")
        .update({ avatar_url: avatarUrl ?? targetUser.avatar_url, updated_at: nowIso })
        .eq("id", targetUser.id);
    } else {
      const { data: byEmail } = await supabase
        .from("users")
        .select("*")
        .ilike("email", email)
        .maybeSingle();

      if (byEmail && profile.email_verified !== false) {
        // Safely link existing email account to this verified Google ID
        const { data: linked } = await supabase
          .from("users")
          .update({
            google_user_id: googleId,
            avatar_url: avatarUrl ?? byEmail.avatar_url,
            updated_at: nowIso,
          })
          .eq("id", byEmail.id)
          .select("*")
          .single();
        targetUser = (linked ?? byEmail) as UserRow;
      } else {
        // Create new customer account automatically
        const { data: created, error: createErr } = await supabase
          .from("users")
          .insert({
            full_name: fullName,
            display_name: displayName,
            email,
            google_user_id: googleId,
            avatar_url: avatarUrl,
            role: "customer",
            show_activity_publicly: true,
          })
          .select("*")
          .single();

        if (createErr) throw createErr;
        targetUser = created as UserRow;

        await createNotification({
          userId: targetUser.id,
          title: "Welcome to CloudRig.np!",
          message:
            "Your Google account is connected. Check live gaming rigs or pre-book your next session now.",
          type: "info",
          link: "/book",
          email: targetUser.email,
        });
      }
    }

    const token = createUserSessionToken(targetUser.id, targetUser.role);
    const nextPath = sanitizeRedirectPath(parsedState.next);
    const response = NextResponse.redirect(`${baseUrl}${nextPath}`);
    response.cookies.set(OAUTH_STATE_COOKIE_NAME, "", { path: "/", maxAge: 0 });
    attachUserCookie(response, token);
    return response;
  } catch (error) {
    console.error("Google OAuth callback error:", error);
    return failRedirect("google_callback_error");
  }
}
