import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "./supabase/admin";
import type { UserRole, UserRow } from "./types";

export const USER_COOKIE_NAME = "gr_user_session";
export const OAUTH_STATE_COOKIE_NAME = "gr_google_oauth_state";
const USER_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days persistent login

function getUserSigningSecret(): string {
  const explicit = process.env.SESSION_COOKIE_SECRET;
  if (explicit && explicit.length >= 16) {
    return `user-session-v1:${explicit}`;
  }
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    throw new Error(
      "Missing SESSION_COOKIE_SECRET or ADMIN_PASSWORD environment variable."
    );
  }
  return crypto
    .createHash("sha256")
    .update(`cloudrig-user-cookie-v1:${adminPassword}`)
    .digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !password) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, "hex");
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

export function hashResetToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

interface UserTokenPayload {
  sub: string;
  role: UserRole;
  iat: number;
  exp: number;
  nonce: string;
}

export function createUserSessionToken(userId: string, role: UserRole): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: UserTokenPayload = {
    sub: userId,
    role,
    iat: now,
    exp: now + USER_COOKIE_MAX_AGE_SECONDS,
    nonce: crypto.randomBytes(10).toString("hex"),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", getUserSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyUserSessionToken(
  token: string | undefined
): UserTokenPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const expected = crypto
      .createHmac("sha256", getUserSigningSecret())
      .update(encoded)
      .digest("base64url");
    if (!safeEqualHex(sig, expected)) return null;

    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as UserTokenPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.sub || typeof payload.exp !== "number" || payload.exp <= now) {
      return null;
    }
    if (payload.role !== "customer" && payload.role !== "admin") return null;
    return payload;
  } catch {
    return null;
  }
}

export function attachUserCookie(response: NextResponse, token: string): void {
  response.cookies.set(USER_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: USER_COOKIE_MAX_AGE_SECONDS,
  });
}

export function clearUserCookie(response: NextResponse): void {
  response.cookies.set(USER_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function sanitizeUser(row: UserRow) {
  return {
    id: row.id,
    full_name: row.full_name,
    display_name: row.display_name || row.full_name.split(" ")[0] || "Gamer",
    email: row.email,
    phone: row.phone,
    avatar_url: row.avatar_url,
    google_linked: Boolean(row.google_user_id),
    role: row.role,
    show_activity_publicly: row.show_activity_publicly,
    created_at: row.created_at,
  };
}

export async function getCurrentUser(): Promise<UserRow | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(USER_COOKIE_NAME)?.value;
  const payload = verifyUserSessionToken(token);
  if (!payload) return null;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("users")
      .select(
        "id, full_name, display_name, email, phone, avatar_url, google_user_id, role, show_activity_publicly, created_at, updated_at"
      )
      .eq("id", payload.sub)
      .maybeSingle();

    if (error || !data) return null;
    return data as UserRow;
  } catch {
    return null;
  }
}

export function getAppBaseUrl(requestUrl?: string): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "");
  if (envUrl) return envUrl;
  if (requestUrl) {
    const parsed = new URL(requestUrl);
    return parsed.origin;
  }
  return "http://localhost:3000";
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export function sanitizeRedirectPath(raw: string | null | undefined): string {
  if (!raw) return "/dashboard";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/dashboard";
}
