import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  getAppBaseUrl,
  getCurrentUser,
  isGoogleOAuthConfigured,
  OAUTH_STATE_COOKIE_NAME,
  sanitizeRedirectPath,
} from "@/lib/user-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const baseUrl = getAppBaseUrl(request.url);
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      `${baseUrl}/login?error=google_not_configured`
    );
  }

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") === "link" ? "link" : "login";
  const nextPath = sanitizeRedirectPath(searchParams.get("next"));

  let linkUserId: string | null = null;
  if (mode === "link") {
    const current = await getCurrentUser();
    if (!current) {
      return NextResponse.redirect(`${baseUrl}/login?error=login_required`);
    }
    linkUserId = current.id;
  }

  const nonce = crypto.randomBytes(16).toString("hex");
  const statePayload = Buffer.from(
    JSON.stringify({ nonce, mode, next: nextPath, linkUserId }),
    "utf8"
  ).toString("base64url");

  const redirectUri = `${baseUrl}/api/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: statePayload,
    access_type: "online",
    prompt: "select_account",
  });

  const response = NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
  response.cookies.set(OAUTH_STATE_COOKIE_NAME, statePayload, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10, // 10 minutes
  });
  return response;
}
