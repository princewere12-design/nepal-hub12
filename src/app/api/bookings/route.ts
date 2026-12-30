import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin, SCREENSHOT_BUCKET } from "@/lib/supabase/admin";
import { isValidUuid } from "@/lib/session-utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const bookingSchema = z.object({
  player_name: z
    .string()
    .trim()
    .min(2, "Please enter your name (at least 2 characters).")
    .max(80, "Name is too long."),
  player_phone: z
    .string()
    .trim()
    .min(7, "Please enter a valid phone number.")
    .max(25, "Phone number is too long.")
    .regex(/^[0-9+\-\s()]+$/, "Phone number contains invalid characters."),
  package_id: z.string().trim().refine(isValidUuid, "Invalid package selected."),
  transaction_id: z
    .string()
    .trim()
    .min(3, "Please enter the eSewa/Fonepay Transaction ID or reference code.")
    .max(100, "Transaction ID is too long."),
});

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { error: "Expected multipart/form-data submission." },
        { status: 400 }
      );
    }

    const formData = await request.formData();

    const parsed = bookingSchema.safeParse({
      player_name: String(formData.get("player_name") ?? ""),
      player_phone: String(formData.get("player_phone") ?? ""),
      package_id: String(formData.get("package_id") ?? ""),
      transaction_id: String(formData.get("transaction_id") ?? ""),
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid input.";
      return NextResponse.json({ error: firstIssue }, { status: 400 });
    }

    const { player_name, player_phone, package_id, transaction_id } = parsed.data;
    const supabase = getSupabaseAdmin();

    // Always resolve price & duration server-side from the database
    const { data: pkg, error: pkgErr } = await supabase
      .from("packages")
      .select("id, name, duration_minutes, price_npr, is_active")
      .eq("id", package_id)
      .eq("is_active", true)
      .maybeSingle();

    if (pkgErr) {
      console.error("Package lookup failed:", pkgErr);
      return NextResponse.json(
        { error: "Failed to verify selected package." },
        { status: 500 }
      );
    }

    if (!pkg) {
      return NextResponse.json(
        { error: "Selected package is no longer available." },
        { status: 400 }
      );
    }

    // Optional screenshot upload
    let screenshotPath: string | null = null;
    const fileEntry = formData.get("screenshot");

    if (fileEntry && fileEntry instanceof File && fileEntry.size > 0) {
      if (fileEntry.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: "Screenshot must be 5 MB or smaller." },
          { status: 400 }
        );
      }

      const ext = ALLOWED_MIME_TYPES[fileEntry.type.toLowerCase()];
      if (!ext) {
        return NextResponse.json(
          { error: "Screenshot must be a PNG, JPG, or WebP image." },
          { status: 400 }
        );
      }

      const fileName = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
      const storagePath = `proofs/${fileName}`;
      const bytes = new Uint8Array(await fileEntry.arrayBuffer());

      const { error: uploadErr } = await supabase.storage
        .from(SCREENSHOT_BUCKET)
        .upload(storagePath, bytes, {
          contentType: fileEntry.type,
          upsert: false,
        });

      if (uploadErr) {
        console.error("Screenshot upload failed:", uploadErr);
        return NextResponse.json(
          {
            error:
              "Failed to upload payment screenshot. Ensure the 'payment-screenshots' bucket exists in Supabase Storage.",
          },
          { status: 500 }
        );
      }

      screenshotPath = storagePath;
    }

    const { data: session, error: insertErr } = await supabase
      .from("sessions")
      .insert({
        player_name,
        player_phone,
        package_id: pkg.id,
        duration_minutes: pkg.duration_minutes,
        amount_npr: pkg.price_npr,
        transaction_id,
        screenshot_url: screenshotPath,
        status: "pending",
        started_at: null,
        end_time: null,
      })
      .select("id, session_token, status, amount_npr, duration_minutes")
      .single();

    if (insertErr || !session) {
      console.error("Session insert failed:", insertErr);
      // Clean up uploaded screenshot if DB insert failed
      if (screenshotPath) {
        await supabase.storage.from(SCREENSHOT_BUCKET).remove([screenshotPath]);
      }
      return NextResponse.json(
        { error: "Could not create booking. Please try again." },
        { status: 500 }
      );
    }

    const response = NextResponse.json(
      {
        id: session.id,
        session_token: session.session_token,
        status: session.status,
        amount_npr: session.amount_npr,
        duration_minutes: session.duration_minutes,
      },
      { status: 201 }
    );

    // Remember this player's session so closing & reopening the browser lets them resume in 1 tap
    response.cookies.set("gr_active_session_token", session.session_token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24, // 24 hours
    });

    return response;
  } catch (error) {
    console.error("POST /api/bookings error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
