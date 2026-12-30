import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";

export default function PrivacyPage() {
  return (
    <div className="gaming-grid-bg min-h-[100dvh] px-4 py-12 text-slate-200 sm:px-6">
      <div className="mx-auto max-w-3xl rounded-3xl border border-white/10 bg-[#11131a]/90 p-6 sm:p-10">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-300 hover:text-sky-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to CloudRig Nepal
        </Link>

        <div className="mt-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-purple-500/15 text-purple-300">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="font-display text-3xl font-extrabold text-white">
            Privacy Policy
          </h1>
        </div>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-slate-300">
          <p>
            CloudRig Nepal collects only the information needed to process your
            gaming session reservations, verify local payments (eSewa / Fonepay),
            and provide secure account access.
          </p>
          <section>
            <h2 className="font-display text-lg font-bold text-white">
              1. Information We Collect
            </h2>
            <p className="mt-1.5">
              Player name, phone number, payment transaction reference, optional
              payment screenshot proofs, and—if you create an account or use
              Google Sign-In—your email address, display name, and profile avatar.
            </p>
          </section>
          <section>
            <h2 className="font-display text-lg font-bold text-white">
              2. How We Use & Protect Data
            </h2>
            <p className="mt-1.5">
              Payment screenshots are stored inside a private, non-public storage
              bucket accessible strictly to authorized administrators for payment
              verification. Live activity feeds only show public display names
              (or &ldquo;Anonymous Gamer&rdquo; when you disable public visibility
              in your account settings). Phone numbers and emails are never shown
              publicly.
            </p>
          </section>
          <section>
            <h2 className="font-display text-lg font-bold text-white">
              3. Session Security
            </h2>
            <p className="mt-1.5">
              Streaming access links are issued strictly while your booking is
              active and immediately revoked when your session timer expires or is
              stopped.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
