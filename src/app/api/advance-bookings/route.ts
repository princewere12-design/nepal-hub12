import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin, SCREENSHOT_BUCKET } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/user-auth";
import { isValidUuid } from "@/lib/session-utils";
import {
  calculatePriceNpr,
  formatNepalTimeLabel,
  generateBookingReference,
  getBookingSettings,
  isMissingRelationError,
  NEPAL_OFFSET_MS,
  runBookingMaintenance,
} from "@/lib/bookings";
import { createNotification } from "@/lib/notifications";
import type { PackageRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const createSchema = z.object({
  pc_id: z.string().refine(isValidUuid, "Please select a valid gaming PC."),
  start_time: z.string().datetime({ message: "Invalid start time." }),
  duration_minutes: z
    .number()
    .int()
    .min(15, "Minimum duration is 15 minutes.")
    .max(720, "Maximum duration is 12 hours."),
  game_name: z.string().trim().min(1).max(80).default("VODKA Game"),
  payment_method: z.enum(["esewa", "fonepay", "khalti"]).default("esewa"),
  transaction_id: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(300).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = getSupabaseAdmin();
    await runBookingMaintenance(supabase);

    const { data, error } = await supabase
      .from("bookings")
      .select("*, gaming_pcs(pc_name)")
      .eq("user_id", user.id)
      .order("start_time", { ascending: false })
      .limit(50);

    if (error) throw error;

    const bookings = (data ?? []).map((row) => {
      const pcRel = row.gaming_pcs as { pc_name?: string } | null;
      return { ...row, pc_name: pcRel?.pc_name ?? "Rig-01" };
    });

    return NextResponse.json({ bookings });
  } catch (error) {
    console.error("GET /api/advance-bookings error:", error);
    return NextResponse.json(
      { error: "Unable to load bookings." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  // Business rule: customer must authenticate before advance booking
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Please log in or continue with Google before booking a PC." },
      { status: 401 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const probe = await supabase.from("bookings").select("id").limit(1);
    if (probe.error && isMissingRelationError(probe.error)) {
      return NextResponse.json(
        {
          error:
            "Database migration v2 has not been run yet. Run supabase/migration_v2_saas.sql in Supabase SQL Editor.",
          migration_required: true,
        },
        { status: 503 }
      );
    }

    await runBookingMaintenance(supabase);
    const settings = await getBookingSettings(supabase);

    const contentType = request.headers.get("content-type") ?? "";
    let rawInput: Record<string, unknown> = {};
    let fileEntry: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const fd = await request.formData();
      rawInput = {
        pc_id: String(fd.get("pc_id") ?? ""),
        start_time: String(fd.get("start_time") ?? ""),
        duration_minutes: Number(fd.get("duration_minutes") ?? 60),
        game_name: String(fd.get("game_name") ?? "VODKA Game"),
        payment_method: String(fd.get("payment_method") ?? "esewa"),
        transaction_id: String(fd.get("transaction_id") ?? "").trim() || undefined,
        notes: String(fd.get("notes") ?? "").trim() || undefined,
      };
      const maybeFile = fd.get("screenshot");
      if (maybeFile && maybeFile instanceof File && maybeFile.size > 0) {
        fileEntry = maybeFile;
      }
    } else {
      rawInput = (await request.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
    }

    const parsed = createSchema.safeParse(rawInput);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid booking data." },
        { status: 400 }
      );
    }

    const {
      pc_id,
      start_time,
      duration_minutes,
      game_name,
      payment_method,
      transaction_id,
      notes,
    } = parsed.data;

    const startMs = Date.parse(start_time);
    const endMs = startMs + duration_minutes * 60 * 1000;
    if (startMs <= Date.now() - 5 * 60 * 1000) {
      return NextResponse.json(
        { error: "Cannot book a time slot in the past." },
        { status: 400 }
      );
    }

    const endTimeIso = new Date(endMs).toISOString();
    const bookingDateStr = new Date(startMs + NEPAL_OFFSET_MS)
      .toISOString()
      .slice(0, 10);

    // Verify PC exists & is active
    const { data: pc, error: pcErr } = await supabase
      .from("gaming_pcs")
      .select("id, pc_name, status, is_active, supported_games")
      .eq("id", pc_id)
      .eq("is_active", true)
      .maybeSingle();

    if (pcErr) throw pcErr;
    if (!pc) {
      return NextResponse.json(
        { error: "Selected gaming PC is not available." },
        { status: 400 }
      );
    }
    if (pc.status === "maintenance") {
      return NextResponse.json(
        { error: `${pc.pc_name} is currently under maintenance.` },
        { status: 409 }
      );
    }

    // Check maintenance blocks
    const { data: maintHit } = await supabase
      .from("maintenance_blocks")
      .select("id, reason")
      .eq("pc_id", pc_id)
      .lt("start_time", endTimeIso)
      .gt("end_time", start_time)
      .limit(1)
      .maybeSingle();

    if (maintHit) {
      return NextResponse.json(
        {
          error: `${pc.pc_name} is unavailable during this time (${maintHit.reason}).`,
        },
        { status: 409 }
      );
    }

    // Compute authoritative price server-side
    const { data: pkgRows } = await supabase
      .from("packages")
      .select("*")
      .eq("is_active", true);
    const { total_amount, package_name } = calculatePriceNpr(
      duration_minutes,
      (pkgRows ?? []) as PackageRow[],
      settings.hourly_rate_npr
    );

    // Optional payment screenshot upload
    let screenshotPath: string | null = null;
    if (fileEntry) {
      if (fileEntry.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: "Screenshot must be 5 MB or smaller." },
          { status: 400 }
        );
      }
      const ext = ALLOWED_MIME_TYPES[fileEntry.type.toLowerCase()];
      if (!ext) {
        return NextResponse.json(
          { error: "Screenshot must be PNG, JPG, or WebP." },
          { status: 400 }
        );
      }
      const storagePath = `bookings/${Date.now()}-${crypto.randomUUID()}.${ext}`;
      const bytes = new Uint8Array(await fileEntry.arrayBuffer());
      const { error: uploadErr } = await supabase.storage
        .from(SCREENSHOT_BUCKET)
        .upload(storagePath, bytes, {
          contentType: fileEntry.type,
          upsert: false,
        });
      if (uploadErr) {
        console.error("Booking screenshot upload failed:", uploadErr);
        return NextResponse.json(
          { error: "Failed to upload payment screenshot." },
          { status: 500 }
        );
      }
      screenshotPath = storagePath;
    }

    const bookingReference = generateBookingReference();
    const expiresAtIso = new Date(
      Date.now() + settings.pending_expiry_minutes * 60 * 1000
    ).toISOString();

    const paymentStatus = transaction_id
      ? "pending_verification"
      : "unpaid";

    const { data: booking, error: insertErr } = await supabase
      .from("bookings")
      .insert({
        user_id: user.id,
        pc_id,
        booking_date: bookingDateStr,
        start_time: new Date(startMs).toISOString(),
        end_time: endTimeIso,
        duration_minutes,
        game_name,
        package_name,
        total_amount,
        payment_method,
        transaction_id: transaction_id || null,
        screenshot_url: screenshotPath,
        payment_status: paymentStatus,
        booking_status: "pending",
        booking_reference: bookingReference,
        notes: notes || null,
        expires_at: expiresAtIso,
      })
      .select("*")
      .single();

    if (insertErr) {
      if (screenshotPath) {
        await supabase.storage.from(SCREENSHOT_BUCKET).remove([screenshotPath]);
      }
      // PostgreSQL exclusion constraint violation (23P01) = overlapping booking
      const code = (insertErr as { code?: string }).code;
      if (code === "23P01" || code === "23505") {
        return NextResponse.json(
          {
            error:
              "That time slot was just reserved by another player. Please choose another available slot.",
          },
          { status: 409 }
        );
      }
      throw insertErr;
    }

    await createNotification({
      userId: user.id,
      title: "Booking Request Received",
      message: `Ref ${bookingReference}: ${pc.pc_name} on ${bookingDateStr} at ${formatNepalTimeLabel(booking.start_time)} NPT (${duration_minutes} mins, Rs ${total_amount}). Status is pending payment verification.`,
      type: "booking",
      link: "/dashboard",
      email: user.email,
    });

    return NextResponse.json(
      { booking: { ...booking, pc_name: pc.pc_name } },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/advance-bookings error:", error);
    return NextResponse.json(
      { error: "Could not create reservation. Please try again." },
      { status: 500 }
    );
  }
}
