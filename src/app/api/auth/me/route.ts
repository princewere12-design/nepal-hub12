import { NextResponse } from "next/server";
import {
  getCurrentUser,
  isGoogleOAuthConfigured,
  sanitizeUser,
} from "@/lib/user-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json(
    {
      user: user ? sanitizeUser(user) : null,
      google_oauth_enabled: isGoogleOAuthConfigured(),
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
