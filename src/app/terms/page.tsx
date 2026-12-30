import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";

export default function TermsPage() {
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
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-300">
            <FileText className="h-6 w-6" />
          </div>
          <h1 className="font-display text-3xl font-extrabold text-white">
            Terms & Conditions
          </h1>
        </div>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-slate-300">
          <section>
            <h2 className="font-display text-lg font-bold text-white">
              1. Time-Based Gaming Rental
            </h2>
            <p className="mt-1.5">
              CloudRig Nepal rents temporary remote access to dedicated PS5
              consoles in NPR (Rs). Sessions begin once payment is verified and
              approved. When the purchased timer reaches zero, the stream
              disconnects and the session locks automatically.
            </p>
          </section>
          <section>
            <h2 className="font-display text-lg font-bold text-white">
              2. Payment Verification & Availability
            </h2>
            <p className="mt-1.5">
              Please verify the live console status badge and test your internet
              connection before paying. All bookings remain pending until
              administrators confirm your eSewa / Fonepay transaction reference.
            </p>
          </section>
          <section>
            <h2 className="font-display text-lg font-bold text-white">
              3. Acceptable Use
            </h2>
            <p className="mt-1.5">
              Players may only use the assigned game inside the streaming window.
              Attempting to escape the game kiosk, tamper with the host system,
              or share active session links with third parties may result in
              immediate session termination without refund.
            </p>
          </section>
          <section>
            <h2 className="font-display text-lg font-bold text-white">
              4. Independence Notice
            </h2>
            <p className="mt-1.5">
              CloudRig Nepal is an independent cloud PS5 gaming rental service
              and is not affiliated with, endorsed by, or sponsored by Sony
              Interactive Entertainment or any third-party game publishers or
              trademark owners.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
