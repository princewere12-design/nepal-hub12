"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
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

  // Booking form state (100% preserved)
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

  // Pre-fill player name & phone when logged in via Google or email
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
    <div className="min-h-[100dvh] bg-[#0a0e14] text-slate-100">
      {/* ================================================================ */}
      {/* CLEAN SOLID NAVIGATION BAR (Official Logo, NO Admin Link)        */}
      {/* ================================================================ */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-[#1e2a38] bg-[#0a0e14]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src="/images/logo-mark.png"
              alt="CloudRig Nepal"
              className="h-9 w-auto object-contain"
            />
            <div>
              <p className="font-display text-lg font-bold leading-none tracking-tight text-white">
                CloudRig <span className="text-[#00b8d4]">Nepal</span>
              </p>
              <p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400">
                Cloud Gaming
              </p>
            </div>
          </Link>

          {/* Desktop navigation */}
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
            <Link href="/book" className="text-[#00b8d4] transition hover:text-[#22cbe4]">
              Pre-Book
            </Link>
          </nav>

          {/* Right actions */}
          <div className="flex items-center gap-2">
            <div className="hidden sm:block">
              {loadingStatus ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1e2a38] bg-[#121a24] px-3 py-1 text-xs text-slate-300">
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
              className="hidden rounded-lg border border-[#243244] bg-[#121a24] px-3.5 py-2 text-xs font-semibold text-white transition hover:border-[#00b8d4] sm:inline-flex"
            >
              Sign In
            </Link>

            <a
              href="#pricing"
              className="brand-btn-primary hidden rounded-lg px-4 py-2 text-xs uppercase tracking-wide sm:inline-flex"
            >
              Start Playing
            </a>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#243244] bg-[#121a24] text-white lg:hidden"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer (NO Admin Portal link) */}
        {mobileMenuOpen && (
          <div className="border-t border-[#1e2a38] bg-[#0a0e14] px-4 py-4 lg:hidden">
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
                  className="rounded-lg px-3 py-2.5 transition hover:bg-[#121a24]"
                >
                  {item.label}
                </a>
              ))}
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#1e2a38] pt-3">
                <Link
                  href="/book"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg border border-[#00b8d4]/40 bg-[#00b8d4]/10 py-2.5 text-center text-xs font-bold text-[#00b8d4]"
                >
                  Pre-Book Slot
                </Link>
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg border border-[#243244] bg-[#121a24] py-2.5 text-center text-xs font-bold text-white"
                >
                  Sign In
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* ================================================================ */}
      {/* 1. CLEAN FULL-SCREEN HERO SECTION (Solid Dark Scrim, Zero Glow)  */}
      {/* ================================================================ */}
      <section className="relative flex min-h-[88dvh] items-center overflow-hidden pb-12 pt-20 sm:min-h-[96dvh] sm:pb-16">
        <div className="absolute inset-0 overflow-hidden">
          <img
            src="/images/hero-city.jpg"
            alt="Open-world coastal city at night"
            className="h-full w-full object-cover object-[62%_center] sm:object-center"
          />
          <div className="absolute inset-0 bg-[#0a0e14]/75" />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(10,14,20,0.96) 0%, rgba(10,14,20,0.72) 55%, rgba(10,14,20,0.28) 100%)",
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(10,14,20,0.4) 0%, rgba(10,14,20,0) 50%, #0a0e14 100%)",
            }}
          />
        </div>

        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:py-20">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-md border border-[#00b8d4]/40 bg-[#00b8d4]/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-[#00b8d4]">
              Nepal&apos;s Cloud Gaming Platform
            </span>

            <h1 className="mt-5 font-display text-[2.45rem] font-extrabold leading-[1.03] tracking-tight text-white sm:text-6xl lg:text-7xl">
              Play PS5 Games{" "}
              <span className="block text-[#00b8d4]">On Your Phone.</span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Stream next-gen PS5 gaming directly inside your mobile or desktop
              browser. Pay locally in NPR with eSewa or Fonepay — no console or
              app install required.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <a
                href="#pricing"
                className="brand-btn-primary inline-flex h-13 w-full items-center justify-center gap-2 rounded-xl px-7 font-display text-sm uppercase tracking-wider sm:w-auto"
              >
                <Zap className="h-4 w-4" />
                Start Playing
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#how-it-works"
                className="inline-flex h-13 w-full items-center justify-center gap-2 rounded-xl border border-[#2c3c50] bg-[#121a24] px-6 font-display text-sm font-bold uppercase tracking-wider text-white transition hover:border-[#00b8d4] sm:w-auto"
              >
                How It Works
              </a>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <StatusBadge
                status={pcStatus}
                remainingSeconds={remainingSeconds}
              />
              <Link
                href="/book"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#243244] bg-[#121a24] px-4 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-[#00b8d4] hover:text-white"
              >
                <CalendarClock className="h-3.5 w-3.5 text-[#00b8d4]" />
                Pre-Book a Slot
              </Link>
            </div>
            {statusError && (
              <p className="mt-2 text-xs text-amber-300">{statusError}</p>
            )}

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-slate-300 sm:text-sm">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[#10b981]" />
                Instant Browser Streaming
              </span>
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[#10b981]" />
                60 FPS Target
              </span>
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[#10b981]" />
                Verified Local Payments
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="pb-24 sm:pb-0">
        {/* Trust Metrics Bar */}
        <div className="border-y border-[#1e2a38] bg-[#0e141c]">
          <div className="mx-auto grid max-w-7xl grid-cols-2 divide-x divide-[#1e2a38] sm:grid-cols-4">
            {[
              { value: "Rs 50", label: "Starting Price" },
              { value: "0 MB", label: "Phone Download" },
              { value: "60 FPS", label: "Stream Target" },
              { value: "1–2 min", label: "Typical Approval" },
            ].map((stat) => (
              <div key={stat.label} className="px-4 py-5 text-center">
                <p className="font-display text-2xl font-bold text-white">
                  {stat.value}
                </p>
                <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  {stat.label}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* ================================================================ */}
        {/* FEATURED GAME SPOTLIGHT                                          */}
        {/* ================================================================ */}
        <section
          id="featured-play"
          className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 sm:pt-20"
        >
          <ScrollReveal>
            <div className="overflow-hidden rounded-2xl border border-[#1e2a38] bg-[#121a24]">
              <div className="grid lg:grid-cols-12">
                <div className="relative h-64 overflow-hidden sm:h-80 lg:col-span-7 lg:h-auto lg:min-h-[380px]">
                  <img
                    src="/images/racing-night.jpg"
                    alt="Open-world night action racing scene"
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-md bg-[#0a0e14]/90 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#00b8d4] border border-[#00b8d4]/30">
                    <Flame className="h-3.5 w-3.5" />
                    Featured • PS5 Console
                  </span>
                </div>

                <div className="flex flex-col justify-center p-6 sm:p-8 lg:col-span-5 lg:p-10">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#00b8d4]">
                    Direct Game Launch
                  </p>
                  <h2 className="mt-2 font-display text-2xl font-bold leading-tight text-white sm:text-3xl">
                    Your Next Gaming Session Starts Here
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-slate-400">
                    Once approved, CloudRig Nepal launches you straight into the
                    game fullscreen inside Chrome or Safari — no launcher menus,
                    no Moonlight app, and no downloads on your phone.
                  </p>

                  <div className="mt-5 flex flex-wrap gap-2 text-[11px] font-medium text-slate-300">
                    <span className="rounded-md border border-[#243244] bg-[#0b1017] px-2.5 py-1">
                      1080p Stream
                    </span>
                    <span className="rounded-md border border-[#243244] bg-[#0b1017] px-2.5 py-1">
                      60 FPS Target
                    </span>
                    <span className="rounded-md border border-[#243244] bg-[#0b1017] px-2.5 py-1">
                      eSewa / Fonepay
                    </span>
                  </div>

                  <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                    <a
                      href="#pricing"
                      className="brand-btn-primary inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl px-5 font-display text-xs uppercase tracking-wider"
                    >
                      <Gamepad2 className="h-4 w-4" />
                      Play Now
                    </a>
                    <Link
                      href="/book"
                      className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[#243244] bg-[#0b1017] px-5 text-xs font-bold uppercase tracking-wider text-white transition hover:border-[#00b8d4]"
                    >
                      <CalendarClock className="h-4 w-4 text-[#00b8d4]" />
                      Pre-Book
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </ScrollReveal>
        </section>

        {/* ================================================================ */}
        {/* GAMING EXPERIENCE GALLERY                                        */}
        {/* ================================================================ */}
        <section
          id="showcase"
          className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20"
        >
          <div className="grid gap-5 md:grid-cols-2">
            <ScrollReveal>
              <div className="overflow-hidden rounded-2xl border border-[#1e2a38] bg-[#121a24]">
                <div className="h-56 overflow-hidden sm:h-64">
                  <img
                    src="/images/mobile-play.jpg"
                    alt="Playing cloud games on a mobile phone"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="p-6">
                  <h3 className="font-display text-lg font-bold text-white">
                    Play on Any Smartphone or Laptop
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-400">
                    Open your browser on Android, iPhone, or Windows, rotate
                    landscape, and play fullscreen instantly.
                  </p>
                </div>
              </div>
            </ScrollReveal>

            <ScrollReveal delayMs={80}>
              <div className="overflow-hidden rounded-2xl border border-[#1e2a38] bg-[#121a24]">
                <div className="h-56 overflow-hidden sm:h-64">
                  <img
                    src="/images/ps5-console.jpg"
                    alt="PlayStation 5 console and wireless controller"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="p-6">
                  <h3 className="font-display text-lg font-bold text-white">
                    Dedicated PS5 Console Hardware
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-400">
                    One player per console with protected session links and
                    automatic session lock when your timer expires.
                  </p>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </section>

        {/* ================================================================ */}
        {/* HOW CLOUDRIG WORKS (3 SOLID STEPS)                               */}
        {/* ================================================================ */}
        <section
          id="how-it-works"
          className="scroll-mt-24 border-y border-[#1e2a38] bg-[#0e141c] py-16 sm:py-20"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <ScrollReveal>
              <div className="mb-12 text-center">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#00b8d4]">
                  Simple Process
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  How CloudRig Nepal Works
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
                },
                {
                  num: "02",
                  icon: QrCode,
                  title: "Scan & Pay",
                  desc: "Pay securely using eSewa or Fonepay QR and paste your transaction reference code.",
                },
                {
                  num: "03",
                  icon: Gamepad2,
                  title: "Get Approved & Play",
                  desc: "Once payment is verified and the PS5 console is online, your game launches directly in your browser.",
                },
              ].map((step, i) => (
                <ScrollReveal key={step.num} delayMs={i * 70}>
                  <div className="gaming-card gaming-card-hover flex h-full flex-col rounded-2xl p-6">
                    <div className="flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#1e2a38] bg-[#0b1017] text-[#00b8d4]">
                        <step.icon className="h-5 w-5" />
                      </div>
                      <span className="font-display text-3xl font-bold text-slate-700">
                        {step.num}
                      </span>
                    </div>
                    <h3 className="mt-5 font-display text-lg font-bold text-white">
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
        {/* LIVE STATUS & CONNECTION TEST                                    */}
        {/* ================================================================ */}
        <section
          id="live"
          className="scroll-mt-24 mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20"
        >
          <ScrollReveal>
            <ConnectionTestCard />
          </ScrollReveal>
          <ScrollReveal delayMs={60}>
            <LiveGamingActivity />
          </ScrollReveal>
        </section>

        {/* ================================================================ */}
        {/* SOLID TRUSTWORTHY PRICING SECTION                                */}
        {/* ================================================================ */}
        <section
          id="pricing"
          className="scroll-mt-24 border-t border-[#1e2a38] bg-[#0e141c] py-16 sm:py-20"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <ScrollReveal>
              <div className="mb-12 text-center">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#00b8d4]">
                  Transparent Pricing
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  Choose Your Gaming Package
                </h2>
                <p className="mx-auto mt-2.5 max-w-xl text-sm text-slate-400">
                  Simple Nepalese Rupee (NPR) pricing. No subscription, no hidden
                  charges.
                </p>
              </div>
            </ScrollReveal>

            {packages.length === 0 ? (
              <div className="gaming-card rounded-2xl p-8 text-center text-sm text-slate-400">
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
                    <ScrollReveal key={pkg.id} delayMs={idx * 70}>
                      <div
                        className={`relative flex h-full flex-col rounded-2xl border p-7 transition ${
                          isPopular
                            ? "border-[#00b8d4] bg-[#121c28]"
                            : isBestValue
                            ? "border-[#10b981]/60 bg-[#121a24]"
                            : "border-[#1e2a38] bg-[#121a24]"
                        } ${isSelected ? "ring-2 ring-[#00b8d4]/40" : ""}`}
                      >
                        {isPopular && (
                          <span className="absolute -top-3 left-6 rounded-md bg-[#00b8d4] px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#04151a]">
                            Popular
                          </span>
                        )}
                        {isBestValue && !isPopular && (
                          <span className="absolute -top-3 left-6 rounded-md bg-[#10b981] px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#041a12]">
                            Best Value
                          </span>
                        )}

                        <div className="flex items-center justify-between">
                          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#1e2a38] bg-[#0b1017] text-[#00b8d4]">
                            <Icon className="h-5 w-5" />
                          </div>
                          <span className="text-xs font-medium text-slate-400">
                            Rs {perMin}/min
                          </span>
                        </div>

                        <h3 className="mt-5 font-display text-xl font-bold text-white">
                          {pkg.name}
                        </h3>
                        <p className="mt-1 text-xs text-slate-400">
                          {formatDurationLabel(pkg.duration_minutes)} dedicated
                          session
                        </p>

                        <div className="my-6 flex items-baseline gap-1.5">
                          <span className="font-display text-5xl font-extrabold tracking-tight text-white tabular-nums">
                            {formatNpr(pkg.price_npr)}
                          </span>
                          <span className="text-xs text-slate-400">/ session</span>
                        </div>

                        <ul className="mb-7 space-y-2.5 text-xs text-slate-300">
                          <li className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-[#10b981]" />
                            Direct fullscreen browser play
                          </li>
                          <li className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-[#10b981]" />
                            No downloads or installs needed
                          </li>
                          <li className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-[#10b981]" />
                            Pay via eSewa or Fonepay QR
                          </li>
                        </ul>

                        <button
                          type="button"
                          onClick={() => selectPackageAndScroll(pkg.id)}
                          className={`mt-auto inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl font-display text-sm font-bold uppercase tracking-wider transition ${
                            isPopular
                              ? "brand-btn-primary"
                              : isBestValue
                              ? "bg-[#10b981] text-[#041a12] hover:bg-[#34d399]"
                              : "border border-[#2c3c50] bg-[#0b1017] text-white hover:border-[#00b8d4]"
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
        {/* PAYMENT & CHECKOUT (100% Preserved Logic)                        */}
        {/* ================================================================ */}
        <section
          id="checkout"
          className="scroll-mt-24 mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20"
        >
          <ScrollReveal>
            <div className="mb-10 text-center">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#00b8d4]">
                Secure Local Checkout
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Scan QR &amp; Submit Payment
              </h2>
              <p className="mx-auto mt-2.5 max-w-xl text-sm text-slate-400">
                Pay using eSewa or Fonepay, paste your reference code, and we
                approve your session shortly.
              </p>
            </div>
          </ScrollReveal>

          <form
            onSubmit={handleSubmit}
            className="grid gap-6 lg:grid-cols-12 lg:items-start"
          >
            {/* QR Code Card */}
            <div className="rounded-2xl border border-[#1e2a38] bg-[#121a24] p-6 lg:col-span-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-white">
                  eSewa / Fonepay QR
                </h3>
                <span className="rounded-md bg-[#10b981]/15 px-2.5 py-1 text-[11px] font-bold text-[#10b981]">
                  Verified QR
                </span>
              </div>

              <div className="flex flex-col items-center rounded-xl border border-[#1e2a38] bg-[#0b1017] p-5 text-center">
                {qrImageUrl ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setQrModalOpen(true)}
                      className="group relative overflow-hidden rounded-xl border-4 border-white bg-white p-2.5 transition hover:scale-[1.02]"
                      aria-label="Enlarge payment QR code"
                    >
                      <img
                        src={qrImageUrl}
                        alt="eSewa / Fonepay Payment QR Code"
                        className="h-52 w-52 object-contain sm:h-64 sm:w-64"
                      />
                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-slate-900/90 px-2.5 py-1 text-[11px] font-semibold text-white">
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
                  <div className="flex h-52 w-full flex-col items-center justify-center rounded-xl border border-dashed border-amber-500/30 bg-amber-500/5 px-4">
                    <QrCode className="mb-2 h-10 w-10 text-amber-400" />
                    <p className="text-sm font-medium text-amber-200">
                      QR Code Not Configured
                    </p>
                  </div>
                )}

                {selectedPackage && (
                  <div className="mt-5 flex w-full items-center justify-between rounded-xl border border-[#00b8d4]/30 bg-[#00b8d4]/10 px-4 py-3">
                    <span className="text-xs font-semibold text-slate-200">
                      Amount ({selectedPackage.name})
                    </span>
                    <span className="font-display text-2xl font-extrabold tabular-nums text-white">
                      {formatNpr(selectedPackage.price_npr)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Form Card */}
            <div className="rounded-2xl border border-[#1e2a38] bg-[#121a24] p-6 sm:p-8 lg:col-span-7">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-xl font-bold text-white">
                    Confirm Your Booking
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Booking stays pending until payment is verified.
                  </p>
                </div>
                {packages.length > 0 && (
                  <select
                    value={selectedPackageId}
                    onChange={(e) => setSelectedPackageId(e.target.value)}
                    aria-label="Selected package"
                    className="h-10 rounded-lg border border-[#243244] bg-[#0b1017] px-3 text-xs font-semibold text-white outline-none focus:border-[#00b8d4]"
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
                        className="h-12 w-full rounded-xl border border-[#243244] bg-[#0b1017] pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-[#00b8d4]"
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
                        className="h-12 w-full rounded-xl border border-[#243244] bg-[#0b1017] pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-[#00b8d4]"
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
                      className="h-12 w-full rounded-xl border border-[#243244] bg-[#0b1017] pl-10 pr-4 font-mono text-sm text-white placeholder-slate-500 outline-none transition focus:border-[#00b8d4]"
                    />
                  </div>
                </div>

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
                    <div className="flex items-center gap-3 rounded-xl border border-[#10b981]/40 bg-[#10b981]/10 p-3">
                      <img
                        src={screenshotPreview}
                        alt="Payment proof preview"
                        className="h-16 w-16 rounded-lg border border-white/10 object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-white">
                          {screenshotFile?.name}
                        </p>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#00b8d4] hover:underline"
                        >
                          <Upload className="h-3 w-3" />
                          Change image
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={clearScreenshot}
                        aria-label="Remove screenshot"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#243244] bg-[#0b1017] text-slate-400 hover:text-rose-400"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#2c3c50] bg-[#0b1017] px-4 py-6 text-center transition hover:border-[#00b8d4]"
                    >
                      <ImagePlus className="h-6 w-6 text-[#00b8d4]" />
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
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      The PS5 console is currently in use. You can submit now to
                      queue up or{" "}
                      <Link href="/book" className="font-bold underline">
                        pre-book a future time slot
                      </Link>
                      .
                    </span>
                  </div>
                )}

                {pcStatus === "offline" && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>
                      The PS5 console currently appears offline. Please check back
                      shortly or reserve a future slot on{" "}
                      <Link href="/book" className="font-bold underline">
                        Book Time
                      </Link>
                      .
                    </span>
                  </div>
                )}

                {submitError && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3.5 text-sm text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || !selectedPackage}
                  className="brand-btn-primary flex h-13 w-full items-center justify-center gap-2 rounded-xl font-display text-sm uppercase tracking-wider disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      Submitting Booking...
                    </>
                  ) : (
                    <>
                      <Zap className="h-4 w-4" />
                      I Have Paid — Start My Session
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* ================================================================ */}
        {/* TRUST & FEATURES (6 CLEAN CARDS)                                 */}
        {/* ================================================================ */}
        <section className="border-y border-[#1e2a38] bg-[#0e141c] py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <ScrollReveal>
              <div className="mb-12 text-center">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#00b8d4]">
                  Why CloudRig Nepal
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  Built for Trust &amp; Simplicity
                </h2>
              </div>
            </ScrollReveal>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  icon: Cpu,
                  title: "Play Without Buying a PS5",
                  desc: "Our dedicated PS5 console handles all heavy graphics while your phone simply streams the live video.",
                },
                {
                  icon: Smartphone,
                  title: "No App Installation Required",
                  desc: "Runs directly in Chrome or Safari. Zero APKs, zero Moonlight or Tailscale configuration.",
                },
                {
                  icon: Wallet,
                  title: "Pay with eSewa & Fonepay",
                  desc: "Fast local QR payments in Nepalese Rupees (NPR) — no international card required.",
                },
                {
                  icon: Monitor,
                  title: "Easy Mobile Access",
                  desc: "Rotate sideways, tap Fullscreen, and play comfortably right after approval.",
                },
                {
                  icon: ShieldCheck,
                  title: "Private Gaming Sessions",
                  desc: "One player per rig with protected access links and automatic session lock on expiry.",
                },
                {
                  icon: Lock,
                  title: "Simple Time-Based Pricing",
                  desc: "Pay strictly for the time you play: Rs 50, Rs 90, or Rs 160 with no monthly commitment.",
                },
              ].map((feat, i) => (
                <ScrollReveal key={feat.title} delayMs={i * 50}>
                  <div className="gaming-card gaming-card-hover flex h-full flex-col rounded-2xl p-6">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#1e2a38] bg-[#0b1017] text-[#00b8d4]">
                      <feat.icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 font-display text-base font-bold text-white">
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

        {/* FAQ */}
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <ScrollReveal>
            <FaqSection />
          </ScrollReveal>
        </div>

        {/* ================================================================ */}
        {/* CLEAN PROFESSIONAL FOOTER (Official Full Logo, NO Admin Link)    */}
        {/* ================================================================ */}
        <footer className="border-t border-[#1e2a38] bg-[#070a0f] py-12">
          <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 md:grid-cols-12">
            <div className="md:col-span-5">
              <img
                src="/images/logo-full.png"
                alt="CloudRig Nepal"
                className="h-20 w-auto object-contain"
              />
              <p className="mt-4 max-w-sm text-xs leading-relaxed text-slate-400">
                Nepal&apos;s browser-based cloud PS5 gaming rental service. Pay
                in NPR via eSewa or Fonepay QR and play directly on your phone
                with zero downloads.
              </p>
            </div>

            <div className="md:col-span-3">
              <p className="text-xs font-bold uppercase tracking-widest text-white">
                Navigation
              </p>
              <ul className="mt-3 space-y-2 text-xs text-slate-400">
                <li>
                  <a href="#how-it-works" className="hover:text-[#00b8d4]">
                    How It Works
                  </a>
                </li>
                <li>
                  <a href="#pricing" className="hover:text-[#00b8d4]">
                    Pricing
                  </a>
                </li>
                <li>
                  <Link href="/book" className="hover:text-[#00b8d4]">
                    Advance Booking
                  </Link>
                </li>
                <li>
                  <Link href="/login" className="hover:text-[#00b8d4]">
                    Customer Login
                  </Link>
                </li>
                <li>
                  <a href="#faq" className="hover:text-[#00b8d4]">
                    FAQ
                  </a>
                </li>
              </ul>
            </div>

            <div className="md:col-span-4">
              <p className="text-xs font-bold uppercase tracking-widest text-white">
                Payments &amp; Legal
              </p>
              <p className="mt-3 text-xs text-slate-400">
                Accepted payments: <strong className="text-slate-200">eSewa</strong> &amp;{" "}
                <strong className="text-slate-200">Fonepay QR</strong> (NPR).
              </p>
              <div className="mt-4 flex flex-wrap gap-5 text-xs text-slate-400">
                <Link href="/privacy" className="hover:text-[#00b8d4]">
                  Privacy Policy
                </Link>
                <Link href="/terms" className="hover:text-[#00b8d4]">
                  Terms &amp; Conditions
                </Link>
              </div>
            </div>
          </div>

          <div className="mx-auto mt-10 max-w-7xl border-t border-[#1e2a38] px-4 pt-6 text-[11px] leading-relaxed text-slate-500 sm:px-6">
            <p>
              © {new Date().getFullYear()} CloudRig Nepal. Independent cloud
              PS5 gaming rental service operated in Nepal. Not affiliated with,
              endorsed by, or sponsored by Sony Interactive Entertainment or any
              third-party game publishers or trademark owners.
            </p>
          </div>
        </footer>
      </div>

      {/* Floating Resume Active/Pending Session Pill */}
      <ResumeSessionBanner />

      {/* Sticky Mobile Bottom Quick-Action Dock */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#1e2a38] bg-[#0a0e14]/95 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-md sm:hidden">
        <div className="flex items-center gap-2.5">
          <a
            href="#pricing"
            className="brand-btn-primary inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl font-display text-xs uppercase tracking-wider"
          >
            <Zap className="h-4 w-4" />
            Play Now
          </a>
          <Link
            href="/book"
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#2c3c50] bg-[#121a24] text-xs font-bold uppercase tracking-wider text-white"
          >
            <CalendarClock className="h-4 w-4 text-[#00b8d4]" />
            Pre-Book
          </Link>
        </div>
      </div>

      {/* Enlarged QR Modal */}
      {qrModalOpen && qrImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setQrModalOpen(false)}
        >
          <div
            className="relative w-full max-w-sm rounded-2xl border border-[#1e2a38] bg-[#121a24] p-6 text-center"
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
            <div className="mx-auto mt-5 inline-block rounded-xl bg-white p-3.5">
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
