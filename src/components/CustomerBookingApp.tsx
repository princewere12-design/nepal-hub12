"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  Flame,
  Gamepad2,
  Gauge,
  Hash,
  ImagePlus,
  Loader2,
  Lock,
  Maximize2,
  Menu,
  Monitor,
  Phone,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Timer,
  Trophy,
  Upload,
  User,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { StatusBadge } from "./StatusBadge";
import { LiveGamingActivity } from "./LiveGamingActivity";
import { ConnectionTestCard } from "./ConnectionTestCard";
import { FaqSection } from "./FaqSection";
import { ScrollReveal } from "./ScrollReveal";
import { ResumeSessionBanner } from "./ResumeSessionBanner";
import { formatDurationLabel, formatNpr } from "@/lib/format";
import type { PackageRow, PcStatus, PublicStatusResponse } from "@/lib/types";

interface CustomerBookingAppProps {
  initialData: PublicStatusResponse | null;
}

export function CustomerBookingApp({ initialData }: CustomerBookingAppProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [pcStatus, setPcStatus] = useState<PcStatus>(
    initialData?.pc_status ?? "offline"
  );
  const [remainingSeconds, setRemainingSeconds] = useState<number>(
    initialData?.remaining_seconds ?? 0
  );
  const [qrImageUrl, setQrImageUrl] = useState<string>(
    initialData?.qr_image_url || "/qr.jpg"
  );
  const [packages, setPackages] = useState<PackageRow[]>(
    initialData?.packages ?? []
  );
  const [loadingStatus, setLoadingStatus] = useState<boolean>(!initialData);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Booking form state (100% preserved existing logic)
  const [selectedPackageId, setSelectedPackageId] = useState<string>(
    initialData?.packages?.[1]?.id ?? initialData?.packages?.[0]?.id ?? ""
  );
  const [playerName, setPlayerName] = useState("");
  const [playerPhone, setPlayerPhone] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not refresh PC status");
      const data = (await res.json()) as PublicStatusResponse;
      setPcStatus(data.pc_status);
      setRemainingSeconds(data.remaining_seconds);
      setQrImageUrl(data.qr_image_url || "/qr.jpg");
      setPackages(data.packages);
      setStatusError(null);
      setSelectedPackageId((prev) => {
        if (prev && data.packages.some((p) => p.id === prev)) return prev;
        return data.packages[1]?.id ?? data.packages[0]?.id ?? "";
      });
    } catch {
      setStatusError("Live status temporarily unavailable.");
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    if (!initialData) void fetchStatus();
    const pollId = window.setInterval(() => void fetchStatus(), 5000);
    return () => window.clearInterval(pollId);
  }, [fetchStatus, initialData]);

  // Pre-fill player name & phone when logged in with Google or email
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { user?: { full_name?: string; phone?: string | null } | null }) => {
        if (d.user?.full_name) {
          setPlayerName((prev) => prev || d.user!.full_name!);
        }
        if (d.user?.phone) {
          setPlayerPhone((prev) => prev || d.user!.phone!);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (pcStatus !== "in_use" || remainingSeconds <= 0) return;
    const tickId = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(tickId);
  }, [pcStatus, remainingSeconds]);

  useEffect(() => {
    return () => {
      if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    };
  }, [screenshotPreview]);

  const selectedPackage =
    packages.find((p) => p.id === selectedPackageId) ?? packages[0] ?? null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
      setScreenshotFile(null);
      setScreenshotPreview(null);
      return;
    }
    if (
      !["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type)
    ) {
      setSubmitError("Please upload a PNG, JPG, or WebP screenshot.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setSubmitError("Screenshot must be 5 MB or smaller.");
      return;
    }
    setSubmitError(null);
    if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    setScreenshotFile(file);
    setScreenshotPreview(URL.createObjectURL(file));
  };

  const clearScreenshot = () => {
    if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    setScreenshotFile(null);
    setScreenshotPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!selectedPackage) {
      setSubmitError("Please select a time package.");
      return;
    }
    if (playerName.trim().length < 2) {
      setSubmitError("Please enter your name.");
      return;
    }
    if (playerPhone.trim().length < 7) {
      setSubmitError("Please enter a valid mobile number.");
      return;
    }
    if (transactionId.trim().length < 3) {
      setSubmitError("Please enter your eSewa / Fonepay Transaction ID.");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("player_name", playerName.trim());
      formData.append("player_phone", playerPhone.trim());
      formData.append("package_id", selectedPackage.id);
      formData.append("transaction_id", transactionId.trim());
      if (screenshotFile) formData.append("screenshot", screenshotFile);

      const res = await fetch("/api/bookings", {
        method: "POST",
        body: formData,
      });

      const payload = (await res.json()) as {
        session_token?: string;
        error?: string;
      };

      if (!res.ok || !payload.session_token) {
        throw new Error(payload.error || "Could not submit booking.");
      }

      router.push(`/session/${payload.session_token}`);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Something went wrong."
      );
      setSubmitting(false);
    }
  };

  const selectPackageAndScroll = (pkgId: string) => {
    setSelectedPackageId(pkgId);
    const el = document.getElementById("checkout");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-[100dvh] bg-[#08090d] text-slate-100">
      {/* ================================================================ */}
      {/* STICKY NAVIGATION BAR                                            */}
      {/* ================================================================ */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/[0.08] bg-[#08090d]/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-purple-500 via-sky-500 to-emerald-400 text-white shadow-lg shadow-purple-500/30">
              <Gamepad2 className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-lg font-extrabold leading-none tracking-tight text-white">
                CloudRig<span className="text-sky-400"> Nepal</span>
              </p>
              <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                Cloud Gaming
              </p>
            </div>
          </Link>

          {/* Desktop nav links */}
          <nav className="hidden items-center gap-6 text-xs font-semibold text-slate-300 lg:flex">
            <a href="#how-it-works" className="transition hover:text-white">
              How It Works
            </a>
            <a href="#pricing" className="transition hover:text-white">
              Pricing
            </a>
            <a href="#live" className="transition hover:text-white">
              Live Status
            </a>
            <a href="#faq" className="transition hover:text-white">
              FAQ
            </a>
            <Link href="/book" className="text-emerald-300 transition hover:text-emerald-200">
              Pre-Book
            </Link>
          </nav>

          {/* Right actions */}
          <div className="flex items-center gap-2">
            <div className="hidden sm:block">
              {loadingStatus ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Checking
                </span>
              ) : (
                <StatusBadge
                  status={pcStatus}
                  remainingSeconds={remainingSeconds}
                  compact
                />
              )}
            </div>

            <Link
              href="/login"
              className="hidden rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-white transition hover:border-purple-400/50 hover:bg-white/10 sm:inline-flex"
            >
              Sign In
            </Link>

            <a
              href="#pricing"
              className="brand-btn-primary hidden rounded-xl px-4 py-2 text-xs font-bold sm:inline-flex"
            >
              Start Playing
            </a>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white lg:hidden"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-white/10 bg-[#08090d]/95 px-4 py-4 backdrop-blur-xl lg:hidden">
            <div className="mb-3 sm:hidden">
              <StatusBadge
                status={pcStatus}
                remainingSeconds={remainingSeconds}
                compact
              />
            </div>
            <div className="flex flex-col gap-1 text-sm font-medium text-slate-200">
              {[
                { href: "#how-it-works", label: "How It Works" },
                { href: "#pricing", label: "Pricing" },
                { href: "#checkout", label: "Pay & Play" },
                { href: "#live", label: "Live Status" },
                { href: "#faq", label: "FAQ" },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl px-3 py-2.5 transition hover:bg-white/5"
                >
                  {item.label}
                </a>
              ))}
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
                <Link
                  href="/book"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2.5 text-center text-xs font-bold text-emerald-300"
                >
                  Pre-Book Slot
                </Link>
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl border border-white/15 bg-white/5 py-2.5 text-center text-xs font-bold text-white"
                >
                  Sign In
                </Link>
              </div>
              <Link
                href="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="mt-1 rounded-xl px-3 py-2 text-center text-xs text-slate-400 hover:text-white"
              >
                Admin Dashboard →
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* ================================================================ */}
      {/* 1. FULL-SCREEN CINEMATIC HERO SECTION                            */}
      {/* ================================================================ */}
      <section className="relative flex min-h-[92dvh] items-center overflow-hidden pb-12 pt-20 sm:min-h-[100dvh] sm:pb-16">
        {/* Huge cinematic background image with slow Ken Burns zoom */}
        <div className="absolute inset-0 overflow-hidden">
          <img
            src="/images/hero-city.jpg"
            alt="Neon coastal city at night after rain"
            className="animate-hero-zoom h-full w-full object-cover object-[62%_center] sm:object-center"
          />
          {/* Moody cinematic overlays for crisp text contrast */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(8,9,13,0.96) 0%, rgba(8,9,13,0.78) 52%, rgba(8,9,13,0.34) 100%)",
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(8,9,13,0.6) 0%, rgba(8,9,13,0.12) 45%, #08090d 100%)",
            }}
          />
          {/* Ambient neon accent glows */}
          <div className="pointer-events-none absolute -left-24 top-1/4 h-72 w-72 rounded-full bg-purple-600/25 blur-[110px]" />
          <div className="pointer-events-none absolute -right-24 bottom-1/4 h-72 w-72 rounded-full bg-sky-500/20 blur-[110px]" />
        </div>

        {/* Hero foreground content */}
        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:py-24">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-purple-400/35 bg-purple-500/15 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-purple-200 backdrop-blur-md sm:px-4 sm:text-[11px]">
              <Sparkles className="h-3.5 w-3.5 text-sky-300" />
              NEPAL&apos;S CLOUD GAMING PLATFORM
            </div>

            <h1 className="mt-5 font-display text-[2.45rem] font-extrabold leading-[1.01] tracking-tight text-white sm:mt-6 sm:text-7xl lg:text-[5.25rem]">
              PLAY PC GAMES{" "}
              <span className="block brand-gradient-text">ON YOUR PHONE.</span>
            </h1>

            <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-200/90 sm:mt-6 sm:text-xl">
              Experience powerful open-world PC gaming directly in your browser.
              No expensive gaming PC, console, or app downloads required.
            </p>

            {/* Primary & Secondary CTAs (Full-width stacked on small phones!) */}
            <div className="mt-7 flex flex-col gap-3 sm:mt-9 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3.5">
              <a
                href="#pricing"
                className="brand-btn-primary inline-flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl px-8 font-display text-sm font-extrabold uppercase tracking-wider sm:w-auto sm:text-base"
              >
                <Zap className="h-5 w-5" />
                START PLAYING
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#how-it-works"
                className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/[0.06] px-7 font-display text-sm font-bold uppercase tracking-wider text-white backdrop-blur-md transition hover:border-sky-400/60 hover:bg-white/10 sm:w-auto"
              >
                HOW IT WORKS
              </a>
            </div>

            {/* Live status & Quick Pre-Book */}
            <div className="mt-6 flex flex-wrap items-center gap-2.5 sm:mt-8 sm:gap-3">
              <StatusBadge
                status={pcStatus}
                remainingSeconds={remainingSeconds}
              />
              <Link
                href="/book"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-4 py-1.5 text-xs font-semibold text-emerald-200 backdrop-blur transition hover:bg-emerald-500/20"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                Pre-Book a Slot
              </Link>
            </div>
            {statusError && (
              <p className="mt-2 text-xs text-amber-300">{statusError}</p>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] font-semibold text-slate-300 sm:mt-9 sm:gap-x-6 sm:text-sm">
              <span className="inline-flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_#10b981]" />
                Instant Browser Streaming
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_10px_#38bdf8]" />
                60 FPS Target
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-purple-400 shadow-[0_0_10px_#8b5cf6]" />
                Secure Local Payments
              </span>
            </div>
          </div>
        </div>

        {/* Subtle scroll cue */}
        <a
          href="#featured-play"
          aria-label="Scroll down"
          className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 flex-col items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400 transition hover:text-white sm:flex"
        >
          <span>Scroll</span>
          <ArrowDown className="h-4 w-4 animate-bounce" />
        </a>
      </section>

      <div className="gaming-grid-bg pb-24 sm:pb-0">
        {/* Compact Key Stats Trust Bar */}
        <div className="border-y border-white/[0.06] bg-[#11131a]/75 backdrop-blur">
          <div className="mx-auto grid max-w-7xl grid-cols-2 divide-x divide-white/[0.06] sm:grid-cols-4">
            {[
              { value: "Rs 50", label: "Starting Price" },
              { value: "0 MB", label: "Phone Download" },
              { value: "60 FPS", label: "Stream Target" },
              { value: "< 2 min", label: "Typical Approval" },
            ].map((stat) => (
              <div key={stat.label} className="px-4 py-4 text-center sm:py-5">
                <p className="font-display text-xl font-extrabold text-white sm:text-2xl">
                  {stat.value}
                </p>
                <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-widest text-slate-400 sm:text-[11px]">
                  {stat.label}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* ================================================================ */}
        {/* FEATURED GAME SPOTLIGHT ("PLAY NOW" CARD)                        */}
        {/* ================================================================ */}
        <section
          id="featured-play"
          className="mx-auto max-w-7xl px-4 pt-12 sm:px-6 sm:pt-20"
        >
          <ScrollReveal>
            <div className="group relative overflow-hidden rounded-[1.75rem] border border-purple-500/30 bg-[#11131a] shadow-[0_28px_80px_-24px_rgba(139,92,246,0.35)] sm:rounded-[2rem]">
              <div className="grid lg:grid-cols-12">
                {/* Cinematic Action Artwork */}
                <div className="relative h-64 overflow-hidden sm:h-80 lg:col-span-7 lg:h-auto lg:min-h-[380px]">
                  <img
                    src="/images/racing-night.jpg"
                    alt="Open-world night street action scene"
                    className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#11131a] via-transparent to-transparent lg:bg-gradient-to-r lg:from-transparent lg:via-[#11131a]/30 lg:to-[#11131a]" />
                  <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/65 px-3 py-1 text-[10px] font-extrabold uppercase tracking-widest text-white backdrop-blur-md">
                    <Flame className="h-3.5 w-3.5 text-amber-400" />
                    Featured • Live Now
                  </span>
                </div>

                {/* Details + Direct Play CTA */}
                <div className="flex flex-col justify-center p-6 sm:p-8 lg:col-span-5 lg:p-10">
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky-400">
                    Direct Kiosk Launch • Rig-01
                  </p>
                  <h2 className="mt-2 font-display text-2xl font-extrabold leading-tight text-white sm:text-4xl">
                    Open-World Action{" "}
                    <span className="brand-gradient-text">Ready to Play</span>
                  </h2>
                  <p className="mt-3 text-xs leading-relaxed text-slate-300 sm:text-sm">
                    Skips every launcher screen and drops you straight into the
                    game inside your mobile browser. Rotate sideways, tap
                    Fullscreen, and play immediately once approved.
                  </p>

                  <div className="mt-5 flex flex-wrap gap-2 text-[11px] font-semibold text-slate-200">
                    <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
                      1080p Stream
                    </span>
                    <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
                      60 FPS Target
                    </span>
                    <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
                      eSewa / Fonepay
                    </span>
                  </div>

                  <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                    <a
                      href="#pricing"
                      className="brand-btn-primary inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl px-5 font-display text-xs font-extrabold uppercase tracking-wider"
                    >
                      <Gamepad2 className="h-4 w-4" />
                      Play Now
                    </a>
                    <Link
                      href="/book"
                      className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-5 text-xs font-bold uppercase tracking-wider text-white transition hover:border-emerald-400/50 hover:bg-white/10"
                    >
                      <CalendarClock className="h-4 w-4 text-emerald-400" />
                      Pre-Book
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </ScrollReveal>
        </section>
        {/* ================================================================ */}
        {/* 2. BOLD GAMING EXPERIENCE SHOWCASE ("YOUR NEXT GAMING SESSION")  */}
        {/* ================================================================ */}
        <section
          id="showcase"
          className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24"
        >
          <ScrollReveal>
            <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-sky-400">
                  Built For Pure Immersion
                </p>
                <h2 className="mt-2 font-display text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-5xl">
                  YOUR NEXT GAMING SESSION{" "}
                  <span className="brand-gradient-text">STARTS HERE.</span>
                </h2>
              </div>
              <p className="max-w-md text-sm text-slate-400 sm:text-base">
                Dedicated cloud gaming hardware streaming directly into your
                mobile or desktop browser — no downloads, no console, no setup.
              </p>
            </div>
          </ScrollReveal>

          {/* Big Cinematic Image Grid */}
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Large Left Feature Banner */}
            <ScrollReveal className="lg:col-span-7">
              <div className="group relative h-[340px] overflow-hidden rounded-3xl border border-white/10 sm:h-[460px]">
                <img
                  src="/images/racing-night.jpg"
                  alt="Night street racing tunnel with neon reflections"
                  className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#08090d] via-[#08090d]/35 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-black/50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-300 backdrop-blur">
                    Low-Latency Streaming
                  </span>
                  <h3 className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
                    Console-Class Visuals. Straight In Your Browser.
                  </h3>
                  <p className="mt-2 max-w-lg text-xs text-slate-300 sm:text-sm">
                    Direct WebRTC streaming launches you straight into your
                    fullscreen session—zero game installation on your phone.
                  </p>
                </div>
              </div>
            </ScrollReveal>

            {/* Stacked Right Feature Images */}
            <div className="grid gap-5 sm:grid-cols-2 lg:col-span-5 lg:grid-cols-1">
              <ScrollReveal delayMs={100}>
                <div className="group relative h-[220px] overflow-hidden rounded-3xl border border-white/10">
                  <img
                    src="/images/mobile-play.jpg"
                    alt="Gamer playing on smartphone in landscape mode"
                    className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#08090d] via-[#08090d]/35 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 p-5">
                    <h3 className="font-display text-xl font-bold text-white">
                      Play Anywhere on Mobile
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-300">
                      Chrome on Android, Safari on iPhone, or any laptop.
                    </p>
                  </div>
                </div>
              </ScrollReveal>

              <ScrollReveal delayMs={180}>
                <div className="group relative h-[220px] overflow-hidden rounded-3xl border border-white/10">
                  <img
                    src="/images/pc-setup.jpg"
                    alt="Custom dark gaming PC tower with electric purple and blue RGB"
                    className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#08090d] via-[#08090d]/35 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 p-5">
                    <h3 className="font-display text-xl font-bold text-white">
                      Dedicated Private Rig
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-300">
                      One player per rig, locked cleanly for your full session.
                    </p>
                  </div>
                </div>
              </ScrollReveal>
            </div>
          </div>

          {/* Highlight Pills */}
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { icon: Monitor, text: "Browser-based gaming" },
              { icon: Smartphone, text: "No game installation" },
              { icon: Maximize2, text: "Fullscreen gaming" },
              { icon: Lock, text: "Dedicated sessions" },
              { icon: Gauge, text: "Low-latency WebRTC" },
            ].map((h) => (
              <div
                key={h.text}
                className="flex items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-[#11131a]/80 px-3.5 py-3 text-xs font-semibold text-slate-200"
              >
                <h.icon className="h-4 w-4 shrink-0 text-purple-400" />
                <span>{h.text}</span>
              </div>
            ))}
          </div>
        </section>

        {/* ================================================================ */}
        {/* 3. HOW CLOUDRIG WORKS (3 VISUAL STEPS)                           */}
        {/* ================================================================ */}
        <section
          id="how-it-works"
          className="scroll-mt-24 border-y border-white/[0.06] bg-[#11131a]/55 py-16 sm:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <ScrollReveal>
              <div className="mb-12 text-center">
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-emerald-400">
                  Zero Friction Setup
                </p>
                <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                  How <span className="brand-gradient-text">CloudRig</span> Works
                </h2>
              </div>
            </ScrollReveal>

            <div className="grid gap-5 md:grid-cols-3">
              {[
                {
                  num: "01",
                  icon: Timer,
                  title: "Choose Your Gaming Time",
                  desc: "Select a gaming package that fits your budget — 30 Mins, 1 Hour, or 2 Hours in NPR.",
                  accent: "from-purple-500/25 to-purple-500/5 text-purple-300 border-purple-500/30",
                },
                {
                  num: "02",
                  icon: QrCode,
                  title: "Scan & Pay",
                  desc: "Pay securely using eSewa or Fonepay QR and paste your transaction reference code.",
                  accent: "from-sky-500/25 to-sky-500/5 text-sky-300 border-sky-500/30",
                },
                {
                  num: "03",
                  icon: Gamepad2,
                  title: "Get Approved & Play",
                  desc: "Once payment is verified and the gaming PC is online, launch your game directly in your browser.",
                  accent: "from-emerald-500/25 to-emerald-500/5 text-emerald-300 border-emerald-500/30",
                },
              ].map((step, i) => (
                <ScrollReveal key={step.num} delayMs={i * 90}>
                  <div className="gaming-card gaming-card-hover relative flex h-full flex-col rounded-3xl p-7">
                    <div className="flex items-center justify-between">
                      <div
                        className={`flex h-13 w-13 items-center justify-center rounded-2xl border bg-gradient-to-br ${step.accent}`}
                      >
                        <step.icon className="h-6 w-6" />
                      </div>
                      <span className="font-display text-5xl font-black text-white/[0.07]">
                        {step.num}
                      </span>
                    </div>
                    <h3 className="mt-6 font-display text-xl font-bold text-white">
                      {step.num} — {step.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-400">
                      {step.desc}
                    </p>
                  </div>
                </ScrollReveal>
              ))}
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* 4. LIVE STATUS + CONNECTION TEST                                 */}
        {/* ================================================================ */}
        <section
          id="live"
          className="scroll-mt-24 mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20"
        >
          <ScrollReveal>
            <ConnectionTestCard />
          </ScrollReveal>
          <ScrollReveal delayMs={80}>
            <LiveGamingActivity />
          </ScrollReveal>
        </section>

        {/* ================================================================ */}
        {/* 5. PREMIUM PRICING SECTION                                       */}
        {/* ================================================================ */}
        <section
          id="pricing"
          className="scroll-mt-24 border-t border-white/[0.06] bg-[#11131a]/40 py-16 sm:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <ScrollReveal>
              <div className="mb-12 text-center">
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-purple-400">
                  Simple Time-Based Pricing
                </p>
                <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                  Pick Your <span className="brand-gradient-text">Gaming Pack</span>
                </h2>
                <p className="mx-auto mt-3 max-w-xl text-sm text-slate-400 sm:text-base">
                  Transparent Nepalese Rupee (NPR) pricing. No hidden fees, no
                  subscriptions, pay only when you play.
                </p>
              </div>
            </ScrollReveal>

            {packages.length === 0 ? (
              <div className="gaming-card rounded-3xl p-8 text-center text-sm text-slate-400">
                {loadingStatus
                  ? "Loading packages..."
                  : "No active packages available right now."}
              </div>
            ) : (
              <div className="grid gap-5 md:grid-cols-3">
                {packages.map((pkg, idx) => {
                  const isSelected = pkg.id === selectedPackage?.id;
                  const isPopular = pkg.duration_minutes === 60 || idx === 1;
                  const isBestValue = pkg.duration_minutes >= 120 || idx === 2;
                  const perMin = (pkg.price_npr / pkg.duration_minutes).toFixed(1);
                  const Icon = isBestValue ? Trophy : isPopular ? Flame : Clock;

                  return (
                    <ScrollReveal key={pkg.id} delayMs={idx * 80}>
                      <div
                        className={`relative flex h-full flex-col rounded-3xl border p-7 transition-all duration-300 ${
                          isPopular
                            ? "border-purple-400/70 bg-gradient-to-b from-purple-950/60 via-[#11131a] to-[#08090d] shadow-[0_24px_60px_-20px_rgba(139,92,246,0.45)]"
                            : isBestValue
                            ? "border-emerald-400/50 bg-gradient-to-b from-emerald-950/40 via-[#11131a] to-[#08090d] shadow-[0_24px_60px_-20px_rgba(16,185,129,0.28)]"
                            : "border-white/10 bg-[#11131a]/90 hover:border-sky-400/45"
                        } ${isSelected ? "ring-2 ring-sky-400/60" : ""}`}
                      >
                        {isPopular && (
                          <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-purple-500 to-sky-500 px-4 py-1 text-[11px] font-extrabold uppercase tracking-widest text-white shadow-lg">
                            POPULAR
                          </span>
                        )}
                        {isBestValue && !isPopular && (
                          <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 px-4 py-1 text-[11px] font-extrabold uppercase tracking-widest text-slate-950 shadow-lg">
                            BEST VALUE
                          </span>
                        )}

                        <div className="flex items-center justify-between">
                          <div
                            className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                              isPopular
                                ? "bg-purple-500/20 text-purple-300"
                                : isBestValue
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-sky-500/15 text-sky-300"
                            }`}
                          >
                            <Icon className="h-6 w-6" />
                          </div>
                          <span className="text-xs font-semibold text-slate-400">
                            Rs {perMin}/min
                          </span>
                        </div>

                        <h3 className="mt-5 font-display text-2xl font-extrabold text-white">
                          {pkg.name}
                        </h3>
                        <p className="mt-1 text-xs text-slate-400">
                          {formatDurationLabel(pkg.duration_minutes)} of dedicated
                          cloud gaming
                        </p>

                        <div className="my-6 flex items-baseline gap-1">
                          <span className="font-display text-5xl font-black tracking-tight text-white tabular-nums">
                            {formatNpr(pkg.price_npr)}
                          </span>
                          <span className="text-xs font-medium text-slate-400">
                            / session
                          </span>
                        </div>

                        <ul className="mb-7 space-y-2.5 text-xs text-slate-300">
                          <li className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            Instant fullscreen browser play
                          </li>
                          <li className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            No downloads or installs needed
                          </li>
                          <li className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            Pay easily with eSewa or Fonepay QR
                          </li>
                        </ul>

                        <button
                          type="button"
                          onClick={() => selectPackageAndScroll(pkg.id)}
                          className={`mt-auto inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-display text-sm font-extrabold uppercase tracking-wider transition active:scale-[0.98] ${
                            isPopular
                              ? "brand-btn-primary"
                              : isBestValue
                              ? "bg-emerald-400 text-slate-950 hover:brightness-110"
                              : "border border-white/15 bg-white/[0.06] text-white hover:border-sky-400/50 hover:bg-white/10"
                          }`}
                        >
                          {isSelected ? "Selected — Pay Below" : `Select ${pkg.name}`}
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </ScrollReveal>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* ================================================================ */}
        {/* 6. DARK GLASS PAYMENT & CHECKOUT EXPERIENCE                      */}
        {/* ================================================================ */}
        <section
          id="checkout"
          className="scroll-mt-24 mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24"
        >
          <ScrollReveal>
            <div className="mb-10 text-center">
              <p className="text-xs font-bold uppercase tracking-[0.22em] text-sky-400">
                Instant Checkout
              </p>
              <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                Scan, Pay & <span className="brand-gradient-text">Launch</span>
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-sm text-slate-400">
                Scan the eSewa / Fonepay QR code below, enter your transaction
                reference, and get approved right into the game.
              </p>
            </div>
          </ScrollReveal>

          <form
            onSubmit={handleSubmit}
            className="grid gap-6 lg:grid-cols-12 lg:items-start"
          >
            {/* Large Clear QR Card */}
            <div className="gaming-card rounded-3xl p-6 lg:col-span-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-white">
                  eSewa / Fonepay QR
                </h3>
                <span className="rounded-full border border-emerald-400/35 bg-emerald-500/12 px-3 py-1 text-[11px] font-bold text-emerald-300">
                  Official QR
                </span>
              </div>

              <div className="flex flex-col items-center rounded-2xl border border-white/10 bg-[#08090d]/80 p-5 text-center">
                {qrImageUrl ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setQrModalOpen(true)}
                      className="group relative overflow-hidden rounded-2xl border-4 border-white bg-white p-2.5 shadow-2xl transition hover:scale-[1.02]"
                      aria-label="Enlarge payment QR code"
                    >
                      <img
                        src={qrImageUrl}
                        alt="eSewa / Fonepay Payment QR Code"
                        className="h-52 w-52 object-contain sm:h-64 sm:w-64"
                      />
                      <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-slate-900/90 px-3 py-1 text-[11px] font-semibold text-white shadow">
                        <Maximize2 className="h-3 w-3" />
                        Zoom
                      </span>
                    </button>
                    <p className="mt-3.5 text-xs text-slate-400">
                      Tap QR to enlarge or screenshot it to scan inside eSewa,
                      Fonepay, Khalti, or Mobile Banking.
                    </p>
                  </>
                ) : (
                  <div className="flex h-56 w-full flex-col items-center justify-center rounded-xl border border-dashed border-amber-500/30 bg-amber-500/5 px-4">
                    <QrCode className="mb-2 h-10 w-10 text-amber-400/80" />
                    <p className="text-sm font-medium text-amber-200">
                      QR Code Not Configured
                    </p>
                  </div>
                )}

                {selectedPackage && (
                  <div className="mt-5 flex w-full items-center justify-between rounded-2xl border border-purple-500/30 bg-purple-500/12 px-4 py-3">
                    <span className="text-xs font-semibold text-purple-100">
                      Payable ({selectedPackage.name})
                    </span>
                    <span className="font-display text-2xl font-black tabular-nums text-white">
                      {formatNpr(selectedPackage.price_npr)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Dark Glass Payment Form */}
            <div className="gaming-card rounded-3xl p-6 sm:p-8 lg:col-span-7">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-xl font-bold text-white">
                    Submit Payment Details
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Your booking stays pending until admin verifies the payment.
                  </p>
                </div>
                {packages.length > 0 && (
                  <select
                    value={selectedPackageId}
                    onChange={(e) => setSelectedPackageId(e.target.value)}
                    aria-label="Selected package"
                    className="h-10 rounded-xl border border-white/15 bg-[#08090d] px-3 text-xs font-semibold text-white outline-none focus:border-purple-400"
                  >
                    {packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatNpr(p.price_npr)}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="player_name"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
                    >
                      Player Name *
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input
                        id="player_name"
                        name="player_name"
                        type="text"
                        required
                        maxLength={80}
                        value={playerName}
                        onChange={(e) => setPlayerName(e.target.value)}
                        placeholder="e.g. Aarav Shrestha"
                        className="h-12 w-full rounded-xl border border-white/15 bg-[#08090d]/85 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-purple-400 focus:ring-2 focus:ring-purple-500/25"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="player_phone"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
                    >
                      Phone Number *
                    </label>
                    <div className="relative">
                      <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input
                        id="player_phone"
                        name="player_phone"
                        type="tel"
                        inputMode="tel"
                        required
                        maxLength={25}
                        value={playerPhone}
                        onChange={(e) => setPlayerPhone(e.target.value)}
                        placeholder="98XXXXXXXX"
                        className="h-12 w-full rounded-xl border border-white/15 bg-[#08090d]/85 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-purple-400 focus:ring-2 focus:ring-purple-500/25"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="transaction_id"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
                  >
                    Transaction ID / Reference Code *
                  </label>
                  <div className="relative">
                    <Hash className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      id="transaction_id"
                      name="transaction_id"
                      type="text"
                      required
                      maxLength={100}
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value)}
                      placeholder="e.g. 0009X8Y7Z or Fonepay PRN"
                      className="h-12 w-full rounded-xl border border-white/15 bg-[#08090d]/85 pl-10 pr-4 font-mono text-sm text-white placeholder-slate-500 outline-none transition focus:border-purple-400 focus:ring-2 focus:ring-purple-500/25"
                    />
                  </div>
                </div>

                {/* Screenshot Upload */}
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Payment Screenshot{" "}
                    <span className="font-normal normal-case text-slate-500">
                      (optional, speeds up approval)
                    </span>
                  </label>
                  <input
                    ref={fileInputRef}
                    id="screenshot"
                    name="screenshot"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="sr-only"
                  />

                  {screenshotPreview ? (
                    <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/5 p-3">
                      <img
                        src={screenshotPreview}
                        alt="Payment proof preview"
                        className="h-18 w-18 rounded-xl border border-white/10 object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-white">
                          {screenshotFile?.name}
                        </p>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:text-sky-200"
                        >
                          <Upload className="h-3 w-3" />
                          Change image
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={clearScreenshot}
                        aria-label="Remove screenshot"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/40 text-slate-400 hover:text-rose-300"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 bg-[#08090d]/60 px-4 py-6 text-center transition hover:border-purple-400/60 hover:bg-purple-500/5"
                    >
                      <ImagePlus className="h-6 w-6 text-purple-300" />
                      <span className="text-sm font-medium text-slate-200">
                        Tap to upload payment screenshot
                      </span>
                      <span className="text-xs text-slate-500">
                        PNG, JPG or WebP — max 5 MB
                      </span>
                    </button>
                  )}
                </div>

                {pcStatus === "in_use" && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      The PC is currently in use. You can submit now to queue up
                      or{" "}
                      <Link href="/book" className="font-bold underline">
                        pre-book a future time slot
                      </Link>
                      .
                    </span>
                  </div>
                )}

                {pcStatus === "offline" && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>
                      The gaming PC currently appears offline. Please check back
                      shortly or reserve a future slot on{" "}
                      <Link href="/book" className="font-bold underline">
                        Book Time
                      </Link>
                      .
                    </span>
                  </div>
                )}

                {submitError && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-500/15 p-3.5 text-sm text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || !selectedPackage}
                  className="brand-btn-primary flex h-14 w-full items-center justify-center gap-2 rounded-2xl font-display text-base font-extrabold uppercase tracking-wider disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      Submitting Booking...
                    </>
                  ) : (
                    <>
                      <Zap className="h-5 w-5" />
                      I Have Paid — Start My Session
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* ================================================================ */}
        {/* 7. TRUST & FEATURES SECTION (6 PREMIUM CARDS)                    */}
        {/* ================================================================ */}
        <section className="border-y border-white/[0.06] bg-[#11131a]/50 py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <ScrollReveal>
              <div className="mb-12 text-center">
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-emerald-400">
                  Why Gamers Choose Us
                </p>
                <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                  Built For <span className="brand-gradient-text">Nepalese Gamers</span>
                </h2>
              </div>
            </ScrollReveal>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  icon: Cpu,
                  title: "Play Without a Gaming PC",
                  desc: "Our dedicated gaming rig runs the game while your phone simply streams the live action.",
                },
                {
                  icon: Smartphone,
                  title: "No App Installation Required",
                  desc: "Works directly inside Chrome or Safari. Zero APKs, zero Moonlight or Tailscale setup.",
                },
                {
                  icon: Wallet,
                  title: "Pay with eSewa & Fonepay",
                  desc: "Instant local QR payments in Nepalese Rupees (NPR) — no international card needed.",
                },
                {
                  icon: Monitor,
                  title: "Easy Mobile Access",
                  desc: "Rotate sideways, tap Fullscreen, and jump right into gameplay within seconds of approval.",
                },
                {
                  icon: ShieldCheck,
                  title: "Private Gaming Sessions",
                  desc: "One dedicated player per rig with protected links and automatic session lock on expiry.",
                },
                {
                  icon: Clock,
                  title: "Simple Time-Based Pricing",
                  desc: "Pay only for the exact time you play: Rs 50, Rs 90, or Rs 160 with no monthly lock-in.",
                },
              ].map((feat, i) => (
                <ScrollReveal key={feat.title} delayMs={i * 60}>
                  <div className="gaming-card gaming-card-hover flex h-full flex-col rounded-3xl p-6">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-500/20 to-sky-500/15 text-sky-300 ring-1 ring-white/10">
                      <feat.icon className="h-6 w-6" />
                    </div>
                    <h3 className="mt-4 font-display text-lg font-bold text-white">
                      {feat.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
                      {feat.desc}
                    </p>
                  </div>
                </ScrollReveal>
              ))}
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* 8. FAQ SECTION                                                   */}
        {/* ================================================================ */}
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <ScrollReveal>
            <FaqSection />
          </ScrollReveal>
        </div>

        {/* ================================================================ */}
        {/* 9. PREMIUM FOOTER                                                */}
        {/* ================================================================ */}
        <footer className="border-t border-white/[0.08] bg-[#06070a] py-12">
          <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 md:grid-cols-12">
            <div className="md:col-span-5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-purple-500 via-sky-500 to-emerald-400 text-white">
                  <Gamepad2 className="h-5 w-5" />
                </div>
                <span className="font-display text-xl font-extrabold text-white">
                  CloudRig<span className="text-sky-400"> Nepal</span>
                </span>
              </div>
              <p className="mt-3 max-w-sm text-xs leading-relaxed text-slate-400">
                Nepal&apos;s instant browser-based cloud gaming PC rental platform.
                Pay in NPR with eSewa or Fonepay QR and play fullscreen on your
                phone with zero app downloads.
              </p>
            </div>

            <div className="md:col-span-3">
              <p className="text-xs font-bold uppercase tracking-widest text-white">
                Navigation
              </p>
              <ul className="mt-3 space-y-2 text-xs text-slate-400">
                <li>
                  <a href="#how-it-works" className="hover:text-white">
                    How It Works
                  </a>
                </li>
                <li>
                  <a href="#pricing" className="hover:text-white">
                    Pricing
                  </a>
                </li>
                <li>
                  <Link href="/book" className="hover:text-white">
                    Advance Booking
                  </Link>
                </li>
                <li>
                  <Link href="/login" className="hover:text-white">
                    Customer Login
                  </Link>
                </li>
                <li>
                  <a href="#faq" className="hover:text-white">
                    FAQ
                  </a>
                </li>
              </ul>
            </div>

            <div className="md:col-span-4">
              <p className="text-xs font-bold uppercase tracking-widest text-white">
                Payments & Policies
              </p>
              <p className="mt-3 text-xs text-slate-400">
                Accepted local payments: <strong className="text-slate-200">eSewa</strong> &{" "}
                <strong className="text-slate-200">Fonepay QR</strong> (NPR).
              </p>
              <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-400">
                <Link href="/privacy" className="hover:text-sky-300">
                  Privacy Policy
                </Link>
                <Link href="/terms" className="hover:text-sky-300">
                  Terms & Conditions
                </Link>
                <Link href="/admin" className="hover:text-purple-300">
                  Admin Portal →
                </Link>
              </div>
            </div>
          </div>

          <div className="mx-auto mt-10 max-w-7xl border-t border-white/[0.06] px-4 pt-6 text-[11px] leading-relaxed text-slate-500 sm:px-6">
            <p>
              © {new Date().getFullYear()} CloudRig Nepal. Independent cloud
              gaming PC rental service operated in Nepal. Not affiliated with,
              endorsed by, or sponsored by any third-party game publishers or
              trademark owners.
            </p>
          </div>
        </footer>
      </div>

      {/* Floating Resume Active/Pending Session Pill (survives closing tab/browser) */}
      <ResumeSessionBanner />

      {/* Sticky Mobile Bottom Quick-Action Dock (App-like thumb UX on phones) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#08090d]/92 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-xl sm:hidden">
        <div className="flex items-center gap-2.5">
          <a
            href="#pricing"
            className="brand-btn-primary inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl font-display text-xs font-extrabold uppercase tracking-wider"
          >
            <Zap className="h-4 w-4" />
            Play Now
          </a>
          <Link
            href="/book"
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/12 text-xs font-bold uppercase tracking-wider text-emerald-200"
          >
            <CalendarClock className="h-4 w-4" />
            Pre-Book
          </Link>
        </div>
      </div>

      {/* Enlarged QR Modal */}
      {qrModalOpen && qrImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
          onClick={() => setQrModalOpen(false)}
        >
          <div
            className="glass-card relative w-full max-w-sm rounded-3xl p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setQrModalOpen(false)}
              aria-label="Close QR modal"
              className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-slate-200 transition hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-display text-xl font-bold text-white">
              Scan to Pay{" "}
              {selectedPackage ? formatNpr(selectedPackage.price_npr) : ""}
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              eSewa / Fonepay / Mobile Banking
            </p>
            <div className="mx-auto mt-5 inline-block rounded-2xl bg-white p-3.5 shadow-2xl">
              <img
                src={qrImageUrl}
                alt="Payment QR Code Full Size"
                className="h-64 w-64 object-contain sm:h-72 sm:w-72"
              />
            </div>
            <p className="mt-4 text-xs text-slate-400">
              Screenshot this QR to scan from your wallet app on the same phone.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
