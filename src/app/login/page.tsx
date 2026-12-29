import { redirect } from "next/navigation";
import { LoginClient } from "@/components/LoginClient";
import {
  getCurrentUser,
  isGoogleOAuthConfigured,
  sanitizeRedirectPath,
} from "@/lib/user-auth";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    mode?: string;
    token?: string;
    error?: string;
    next?: string;
  }>;
}) {
  const params = await searchParams;
  const user = await getCurrentUser();
  const nextPath = sanitizeRedirectPath(params.next);

  if (user && params.mode !== "reset") {
    redirect(nextPath);
  }

  const initialMode =
    params.mode === "register" ||
    params.mode === "forgot" ||
    params.mode === "reset"
      ? params.mode
      : "login";

  return (
    <LoginClient
      initialMode={initialMode}
      resetToken={params.token || ""}
      initialError={params.error || null}
      googleEnabled={isGoogleOAuthConfigured()}
      nextPath={nextPath}
    />
  );
}
