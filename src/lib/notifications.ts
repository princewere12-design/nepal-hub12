import { getSupabaseAdmin } from "./supabase/admin";

interface SendNotificationInput {
  userId: string;
  title: string;
  message: string;
  type?:
    | "info"
    | "booking"
    | "payment"
    | "reminder"
    | "ready"
    | "cancelled"
    | "rescheduled"
    | "queue";
  link?: string | null;
  email?: string | null;
}

export async function createNotification(input: SendNotificationInput): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from("notifications").insert({
      user_id: input.userId,
      title: input.title,
      message: input.message,
      type: input.type ?? "info",
      link: input.link ?? null,
      is_read: false,
    });

    if (input.email) {
      await sendOptionalEmail({
        to: input.email,
        subject: `CloudRig.np — ${input.title}`,
        text: input.message,
      });
    }
  } catch (err) {
    console.error("Failed to create notification:", err);
  }
}

export async function sendOptionalEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from =
    process.env.EMAIL_FROM?.trim() || "CloudRig.np <onboarding@resend.dev>";

  if (!apiKey) {
    return false;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html:
          params.html ||
          `<div style="font-family:system-ui,sans-serif;line-height:1.5;color:#0f172a">
            <h2 style="margin:0 0 8px;color:#059669">${escapeHtml(params.subject)}</h2>
            <p style="margin:0 0 16px">${escapeHtml(params.text)}</p>
            <p style="font-size:12px;color:#64748b">CloudRig.np Gaming Platform</p>
          </div>`,
      }),
    });
    return res.ok;
  } catch (err) {
    console.error("Optional email send failed:", err);
    return false;
  }
}

function escapeHtml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
