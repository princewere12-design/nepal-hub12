"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Gamepad2,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Phone,
  User,
} from "lucide-react";
import { SiteNav } from "./SiteNav";

type AuthMode = "login" | "register" | "forgot" | "reset";

interface LoginClientProps {
  initialMode: AuthMode;
  resetToken: string;
  initialError: string | null;
  googleEnabled: boolean;
  nextPath: string;
}

const ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    "Google Login is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel / .env.local.",
  google_cancelled: "Google Sign-In was cancelled.",
  invalid_oauth_state: "Login session expired. Please try Google Sign-In again.",
  google_token_failed: "Google authorization failed. Please try again.",
  google_profile_failed: "Could not read your Google profile.",
  google_callback_error: "Something went wrong during Google Sign-In.",
  login_required: "Please sign in first to link your Google account.",
};

export function LoginClient({
  initialMode,
  resetToken,
  initialError,
  googleEnabled,
  nextPath,
}: LoginClientProps) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    initialError ? (ERROR_MESSAGES[initialError] ?? initialError) : null
  );
  const [success, setSuccess] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setSuccess(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      if (mode === "login") {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || "Login failed.");
        router.push(nextPath);
        router.refresh();
        return;
      }

      if (mode === "register") {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ full_name: fullName, email, phone, password }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || "Could not create account.");
        router.push(nextPath);
        router.refresh();
        return;
      }

      if (mode === "forgot") {
        const res = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const data = (await res.json()) as { error?: string; message?: string };
        if (!res.ok) throw new Error(data.error || "Request failed.");
        setSuccess(
          data.message ||
            "If an account exists for that email, a reset link was sent."
        );
        return;
      }

      if (mode === "reset") {
        const res = await fetch("/api/auth/reset-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: resetToken, password }),
        });
        const data = (await res.json()) as { error?: string; message?: string };
        if (!res.ok) throw new Error(data.error || "Could not reset password.");
        setSuccess(data.message || "Password updated! Please sign in.");
        setMode("login");
        setPassword("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="gaming-grid-bg min-h-[100dvh]">
      <SiteNav active="login" />

      <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-10 sm:py-16">
        <div className="rounded-3xl border border-white/10 bg-[#0f121b]/95 p-6 shadow-2xl shadow-black/60 backdrop-blur sm:p-8">
          <div className="text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/20">
              <Gamepad2 className="h-6 w-6" />
            </div>
            <h1 className="mt-4 font-display text-2xl font-bold text-white">
              {mode === "login" && "Welcome Back"}
              {mode === "register" && "Create Your Account"}
              {mode === "forgot" && "Forgot Password"}
              {mode === "reset" && "Set New Password"}
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              {mode === "login" &&
                "Sign in to pre-book PCs, join the queue, and manage live sessions."}
              {mode === "register" &&
                "Join CloudRig.np to reserve gaming time on any device."}
              {mode === "forgot" &&
                "Enter your account email and we'll send a reset link."}
              {mode === "reset" && "Choose a new password for your account."}
            </p>
          </div>

          {/* Official Google OAuth 2.0 Button */}
          {(mode === "login" || mode === "register") && (
            <div className="mt-6 space-y-3">
              <a
                href={`/api/auth/google?next=${encodeURIComponent(nextPath)}`}
                className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-white/15 bg-white text-sm font-semibold text-slate-900 shadow transition hover:bg-slate-100 active:scale-[0.99]"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.88-3c-1.07.72-2.45 1.15-4.05 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.29 14.3a7.22 7.22 0 0 1 0-4.6V6.59H1.28a12 12 0 0 0 0 10.82l4.01-3.11z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.59l4.01 3.11C6.23 6.86 8.88 4.75 12 4.75z"
                  />
                </svg>
                Continue with Google
              </a>

              {!googleEnabled && (
                <p className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-200/90">
                  Admin: set <code className="font-mono">GOOGLE_CLIENT_ID</code> &{" "}
                  <code className="font-mono">GOOGLE_CLIENT_SECRET</code> in Vercel
                  to activate Google OAuth 2.0.
                </p>
              )}

              <div className="flex items-center gap-3 py-1">
                <span className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] uppercase tracking-wider text-slate-500">
                  or continue with email
                </span>
                <span className="h-px flex-1 bg-white/10" />
              </div>
            </div>
          )}

          {/* Email / Password Form */}
          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            {mode === "register" && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Aarav Shrestha"
                      className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 pl-10 pr-3 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Phone Number (optional)
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="98XXXXXXXX"
                      className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 pl-10 pr-3 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>
              </>
            )}

            {mode !== "reset" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 pl-10 pr-3 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
            )}

            {mode !== "forgot" && (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-300">
                    {mode === "reset" ? "New Password" : "Password"}
                  </label>
                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() => switchMode("forgot")}
                      className="text-xs text-cyan-400 hover:text-cyan-300"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  {mode === "reset" ? (
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  ) : (
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  )}
                  <input
                    type="password"
                    required
                    minLength={mode === "login" ? 1 : 6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 pl-10 pr-3 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2.5 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2.5 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{success}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 font-display text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-50"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "login" && "Sign In"}
              {mode === "register" && "Create Account"}
              {mode === "forgot" && "Send Reset Link"}
              {mode === "reset" && "Update Password"}
            </button>
          </form>

          {/* Footer Mode Switchers */}
          <div className="mt-5 text-center text-xs text-slate-400">
            {mode === "login" && (
              <>
                New to CloudRig.np?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("register")}
                  className="font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  Create an account
                </button>
              </>
            )}
            {mode === "register" && (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  className="font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  Sign in
                </button>
              </>
            )}
            {(mode === "forgot" || mode === "reset") && (
              <button
                type="button"
                onClick={() => switchMode("login")}
                className="font-semibold text-emerald-400 hover:text-emerald-300"
              >
                ← Back to sign in
              </button>
            )}
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] text-slate-500">
          Prefer instant walk-in QR play without an account?{" "}
          <Link href="/" className="text-slate-300 underline hover:text-white">
            Book directly on homepage
          </Link>
        </p>
      </main>
    </div>
  );
}
