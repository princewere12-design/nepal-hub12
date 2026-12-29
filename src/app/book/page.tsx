import { BookingClient } from "@/components/BookingClient";
import { getCurrentUser, sanitizeUser } from "@/lib/user-auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSystemConfig } from "@/lib/session-utils";

export const dynamic = "force-dynamic";

export default async function BookPage() {
  const user = await getCurrentUser();
  let qrImageUrl = "/qr.jpg";
  try {
    const supabase = getSupabaseAdmin();
    const cfg = await getSystemConfig(supabase);
    qrImageUrl = cfg.qr_image_url?.trim() || "/qr.jpg";
  } catch {
    // keep default
  }

  return (
    <BookingClient
      initialUser={user ? sanitizeUser(user) : null}
      qrImageUrl={qrImageUrl}
    />
  );
}
