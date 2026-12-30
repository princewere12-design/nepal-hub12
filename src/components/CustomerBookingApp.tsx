"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Hash,
  ImagePlus,
  Loader2,
  Maximize2,
  Menu,
  Monitor,
  Phone,
  Smartphone,
  Upload,
  User,
  X,
} from "lucide-react";
import { StatusBadge } from "./StatusBadge";
import { LiveGamingActivity } from "./LiveGamingActivity";
import { ConnectionTestCard } from "./ConnectionTestCard";
import { FaqSection } from "./FaqSection";
import { ResumeSessionBanner } from "./ResumeSessionBanner";
import { MaskedChars, MaskedLines } from "./SplitTextHelpers";
import { useMarksverseMotion } from "@/hooks/useMarksverseMotion";
import { formatDurationLabel, formatNpr } from "@/lib/format";
import type { PackageRow, PcStatus, PublicStatusResponse } from "@/lib/types";

const WALK_STEPS = [
  {
    title: "Pick your gaming time",
    body: "Choose 30 minutes, 1 hour, or 2 hours priced clearly in NPR. Check the live console strip first so you know when the PS5 is open.",
  },
  {
    title: "Pay with Khalti, eSewa or Fonepay",
    body: "Scan the large QR code using Khalti, eSewa, Fonepay, or any mobile banking app and paste your Transaction ID.",
  },
  {
    title: "Quick verification & handoff",
    body: "Keep your waiting screen open. Once your payment reference is confirmed, your private browser stream unlocks automatically in 1 to 2 minutes.",
  },
  {
    title: "Play fullscreen until time runs out",
    body: "Rotate sideways, tap Fullscreen, and play straight inside your browser. Your server-synced countdown keeps track of every minute — return anytime to book again.",
  },
];

interface CustomerBookingAppProps {
  initialData: PublicStatusResponse | null;
}

export function CustomerBookingApp({ initialData }: CustomerBookingAppProps) {
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useMarksverseMotion(rootRef);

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
  const [nowHour, setNowHour] = useState<number>(12);
  const [nowClockLabel, setNowClockLabel] = useState<string>("");

  // Booking form state (100% preserved existing backend integration)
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

  // Sync local Nepal clock for the 24-hour hero timeline strip
  useEffect(() => {
    const updateClock = () => {
      const nepalNow = new Date(Date.now() + (5 * 60 + 45) * 60000);
      setNowHour(nepalNow.getUTCHours());
      const h24 = nepalNow.getUTCHours();
      const m = String(nepalNow.getUTCMinutes()).padStart(2, "0");
      const suffix = h24 >= 12 ? "pm" : "am";
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      setNowClockLabel(`${h12}:${m} ${suffix}`);
    };
    updateClock();
    const id = window.setInterval(updateClock, 30000);
    return () => window.clearInterval(id);
  }, []);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not refresh status");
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

  const freeHoursLeftToday = useMemo(
    () => Math.max(0, 23 - nowHour),
    [nowHour]
  );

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
    <div ref={rootRef} className="min-h-[100dvh] bg-[#171717] text-white">
      {/* Exact Marksverse GSAP-scrubbed scroll progress bar */}
      <div
        className="scroll-progress"
        data-scroll-progress
        aria-hidden="true"
      />

      {/* Exact Marksverse full-screen count-up curtain loader */}
      <div data-loader className="loader" aria-hidden="true">
        <span data-loader-count data-count-to="60" className="tabular">
          00
        </span>
        <span className="loader-unit font-display font-medium">minutes</span>
      </div>

      {/* ================================================================ */}
      {/* 0. ANNOUNCEMENT BAR (Exact Marksverse 40px top strip)            */}
      {/* ================================================================ */}
      <div className="flex min-h-[40px] items-center justify-center bg-[#00b8d4] px-4 py-1.5 text-center text-[13px] font-medium text-[#061418]">
        <span>
          Now 1 hour for NPR 90. Same instant browser launch.{" "}
          <Link href="/book" className="font-semibold underline underline-offset-4">
            Pre-book a slot →
          </Link>
        </span>
      </div>

      {/* ================================================================ */}
      {/* 1. STICKY HEADER (65px, glass #171717/90, NO Admin link)         */}
      {/* ================================================================ */}
      <header className="sticky top-0 z-40 border-b border-[#333333] bg-[#171717]/90 backdrop-blur-md">
        <div className="wrap flex h-16 items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src="/images/logo-mark.png"
              alt="CloudRig Nepal"
              className="h-7 w-auto object-contain"
            />
            <span className="font-display text-[20px] font-medium leading-[28px] tracking-tight text-white">
              CloudRig Nepal
            </span>
          </Link>

          <nav className="hidden items-center gap-8 text-[14px] font-medium text-[#d1d1d1] md:flex">
            <a href="#game" className="transition hover:text-white">
              The experience
            </a>
            <a href="#how" className="transition hover:text-white">
              How it works
            </a>
            <a href="#need" className="transition hover:text-white">
              What you need
            </a>
            <a href="#price" className="transition hover:text-white">
              Price
            </a>
            <a href="#questions" className="transition hover:text-white">
              Questions
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="hidden text-[14px] font-medium text-[#d1d1d1] transition hover:text-white sm:inline-flex"
            >
              Sign in
            </Link>
            <a
              href="#checkout"
              className="brand-btn-primary hidden h-9 items-center justify-center rounded-[8px] px-3 text-[14px] sm:inline-flex"
            >
              Start playing
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className="flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#333333] text-white md:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-[#333333] bg-[#171717] px-5 py-4 md:hidden">
            <div className="flex flex-col gap-1 text-[15px] font-medium text-[#d1d1d1]">
              <a href="#game" onClick={() => setMobileMenuOpen(false)} className="py-2 hover:text-white">
                The experience
              </a>
              <a href="#how" onClick={() => setMobileMenuOpen(false)} className="py-2 hover:text-white">
                How it works
              </a>
              <a href="#need" onClick={() => setMobileMenuOpen(false)} className="py-2 hover:text-white">
                What you need
              </a>
              <a href="#price" onClick={() => setMobileMenuOpen(false)} className="py-2 hover:text-white">
                Price
              </a>
              <a href="#questions" onClick={() => setMobileMenuOpen(false)} className="py-2 hover:text-white">
                Questions
              </a>
              <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-[#333333] pt-3">
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex h-11 items-center justify-center rounded-[10px] border border-[#5c5c5c] text-[14px] font-medium text-white"
                >
                  Sign in
                </Link>
                <a
                  href="#checkout"
                  onClick={() => setMobileMenuOpen(false)}
                  className="brand-btn-primary flex h-11 items-center justify-center rounded-[10px] text-[14px]"
                >
                  Start playing
                </a>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* ================================================================ */}
      {/* 2. HERO SECTION (Exact Marksverse Full-Bleed Left-Aligned Layout)*/}
      {/* ================================================================ */}
      <section id="top" className="bg-[#171717] pb-16 sm:pb-24">
        <div className="relative flex min-h-[min(88svh,760px)] items-center overflow-hidden">
          {/* Full-bleed right-focused cinematic key art */}
          <img
            src="/images/hero-city.jpg"
            alt="Neon coastal open-world city at night"
            className="absolute inset-0 h-full w-full object-cover object-[72%_center]"
          />
          {/* Exact Marksverse dual gradient scrim (dark left text zone + seamless bottom fade) */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(23,23,23,0) 68%, #171717 100%), linear-gradient(90deg, #171717 0%, rgba(23,23,23,0.9) 38%, rgba(23,23,23,0.2) 72%, rgba(23,23,23,0) 100%)",
            }}
          />

          <div className="wrap relative z-10 py-20 sm:py-24">
            <div className="max-w-[580px]">
              {/* Official brand mark + label */}
              <div data-hero-fade className="mb-5 flex items-center gap-3">
                <img
                  src="/images/logo-mark.png"
                  alt="CloudRig Nepal Mark"
                  className="h-9 w-auto object-contain sm:h-11"
                />
                <span className="text-[12px] font-medium uppercase tracking-[0.2em] text-[#8ee8f5]">
                  CloudRig Nepal
                </span>
              </div>

              <h1
                data-hero-title
                className="font-display text-[clamp(2.5rem,5.6vw,4.75rem)] font-medium leading-[0.98] tracking-[-0.035em] text-white [text-wrap:balance]"
                style={{ textShadow: "0 2px 24px rgba(23,23,23,0.65)" }}
              >
                <MaskedLines
                  lines={["YOUR GAMES.", "YOUR WORLD.", "ANYWHERE."]}
                />
              </h1>

              <p
                data-hero-fade
                className="mt-6 max-w-[34em] text-[clamp(1.02rem,1.5vw,1.25rem)] font-normal leading-[1.5] text-[#e6e6e6]"
              >
                Experience powerful PS5 gaming directly from your browser. No
                expensive console required. Just connect, play, and enjoy.
              </p>

              {/* Translucent dark announcement/price pill (Marksverse signature) */}
              <div
                data-hero-fade
                className="mt-7 inline-flex max-w-full flex-wrap items-center gap-2.5 rounded-[10px] border border-white/25 bg-[#0b0b0b]/70 px-3 py-2 text-[13px] backdrop-blur-sm"
              >
                <span className="rounded-[6px] bg-[#00b8d4] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#061418]">
                  NPR
                </span>
                <span className="tabular text-[#bdbdbd] line-through">
                  NPR 100 / 30 min
                </span>
                <span className="tabular font-medium text-white">
                  NPR 50 for 30 min · NPR 90 for a full hour
                </span>
              </div>

              {/* Primary / Secondary CTA Row */}
              <div
                data-hero-fade
                className="mt-7 flex flex-wrap items-center gap-3"
              >
                <a
                  href="#checkout"
                  data-magnetic
                  className="brand-btn-primary inline-flex h-12 items-center justify-center rounded-[10px] px-5 text-[14px]"
                >
                  START PLAYING
                </a>
                <a
                  href="#game"
                  data-magnetic
                  className="inline-flex h-12 items-center justify-center rounded-[10px] border border-[#5c5c5c] bg-[#0b0b0b]/70 px-5 text-[14px] font-medium text-white transition hover:border-white"
                >
                  EXPLORE CLOUDRIG
                </a>
                <Link
                  href="/book"
                  className="px-2 text-[14px] font-medium text-white underline underline-offset-4 transition hover:text-[#8ee8f5]"
                >
                  Pre-book a slot
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Embedded Live 24-Hour Console Availability Strip (Marksverse signature) */}
        <figure className="wrap mt-6">
          <div
            data-rail-meta
            className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#a3a3a3]"
          >
            <span className="tabular">
              It is <strong className="font-medium text-white">{nowClockLabel || "—"}</strong>{" "}
              in Nepal (NPT)
            </span>
            <div className="flex items-center gap-3">
              {loadingStatus ? (
                <span>Checking live console...</span>
              ) : (
                <StatusBadge
                  status={pcStatus}
                  remainingSeconds={remainingSeconds}
                  compact
                />
              )}
              <span className="tabular hidden sm:inline">
                {freeHoursLeftToday} hrs left today
              </span>
            </div>
          </div>

          <div className="grid h-16 grid-cols-[repeat(24,minmax(0,1fr))] items-end gap-[2px] sm:h-24 sm:gap-1">
            {Array.from({ length: 24 }).map((_, hour) => {
              const isPast = hour < nowHour;
              const isNow = hour === nowHour;
              const isPlayingNow = isNow && pcStatus === "in_use";
              return (
                <div
                  key={hour}
                  title={`${hour}:00 NPT`}
                  className={`rail-cell rounded-[3px] transition-colors sm:rounded-[6px] ${
                    isNow
                      ? isPlayingNow
                        ? "h-full bg-[#f59e0b]"
                        : pcStatus === "available"
                        ? "h-full bg-[#00b8d4]"
                        : "h-full bg-[#5c5c5c]"
                      : isPast
                      ? "h-[38%] bg-[#333333]"
                      : "h-[72%] bg-[#262626] hover:bg-[#3a3a3a]"
                  }`}
                />
              );
            })}
          </div>

          <div
            data-rail-meta
            className="mt-2 flex items-center justify-between font-mono text-[10px] text-[#a3a3a3]"
          >
            <span>12 am</span>
            <span>6 am</span>
            <span>12 pm</span>
            <span>6 pm</span>
            <span>12 am</span>
          </div>

          <div
            data-rail-meta
            className="mt-5 flex flex-wrap items-center gap-2.5"
          >
            <span className="mr-1 text-[13px] text-[#a3a3a3]">
              Quick pack — tap to book:
            </span>
            {packages.map((pkg) => (
              <button
                key={pkg.id}
                type="button"
                onClick={() => selectPackageAndScroll(pkg.id)}
                className="tabular inline-flex h-10 items-center rounded-[10px] border border-[#5c5c5c] bg-transparent px-4 text-[13px] font-medium text-white transition hover:border-[#00b8d4] hover:bg-[#00b8d4]/15"
              >
                {pkg.name} · {formatNpr(pkg.price_npr)}
              </button>
            ))}
          </div>
          {statusError && (
            <p className="mt-2 text-xs text-amber-300">{statusError}</p>
          )}
        </figure>
      </section>

      {/* ================================================================ */}
      {/* 3. VELOCITY-REACTIVE MARQUEE BAND (Pick · Pay · Play)            */}
      {/* ================================================================ */}
      <div
        className="band border-t border-[#333333] bg-[#171717]"
        aria-hidden="true"
      >
        <div className="band-track font-display text-white" data-band-track>
          {Array.from({ length: 8 }).map((_, i) => (
            <span key={i}>
              Pick <i /> Pay <i /> Play <i />
            </span>
          ))}
        </div>
      </div>

      {/* ================================================================ */}
      {/* 4. IMAGE-HEAVY SHOWCASE (#game — 21/9 Wide + Twin 16/9 Cards)    */}
      {/* ================================================================ */}
      <section
        id="game"
        className="scroll-mt-24 border-t border-[#333333] bg-[#171717] py-20 sm:py-28"
      >
        <div className="wrap">
          <div className="mb-12 grid gap-6 lg:grid-cols-2 lg:items-end lg:gap-20">
            <h2
              data-reveal
              className="font-display text-[clamp(2rem,4.6vw,3.5rem)] font-medium leading-[1.05] tracking-[-0.03em] text-white"
            >
              <MaskedLines lines={["One console. Full action."]} />
            </h2>
            <p className="max-w-[34em] text-[clamp(1.0625rem,1.5vw,1.25rem)] leading-[1.5] text-[#d1d1d1]">
              The game runs live on our dedicated PS5 console in Nepal and
              streams fullscreen straight to your mobile or laptop browser.
              Nothing to download on your phone.
            </p>
          </div>

          <div data-rows className="grid gap-5 sm:grid-cols-2">
            {/* Full-span wide 21/9 cinematic showcase */}
            <figure className="group relative aspect-[16/9] overflow-hidden rounded-[20px] border border-[#333333] bg-[#1c1c1c] sm:col-span-2 sm:aspect-[21/9]">
              <img
                src="/images/racing-night.jpg"
                alt="Midnight open-world street racing scene"
                className="shot-img h-full w-full object-cover"
              />
              <figcaption className="absolute bottom-4 left-4 rounded-full border border-white/15 bg-[#171717]/80 px-4 py-1.5 text-[12px] font-medium text-white backdrop-blur-md">
                Direct WebRTC streaming · 1080p 60 FPS target
              </figcaption>
            </figure>

            {/* Side-by-side 16/9 PS5 Console card */}
            <figure className="group relative aspect-[16/9] overflow-hidden rounded-[20px] border border-[#333333] bg-[#1c1c1c]">
              <img
                src="/images/ps5-console.jpg"
                alt="Dedicated PlayStation 5 console and wireless controller"
                className="shot-img h-full w-full object-cover"
              />
              <figcaption className="absolute bottom-4 left-4 rounded-full border border-white/15 bg-[#171717]/80 px-4 py-1.5 text-[12px] font-medium text-white backdrop-blur-md">
                Dedicated PS5 Console
              </figcaption>
            </figure>

            {/* Side-by-side 16/9 Mobile play card */}
            <figure className="group relative aspect-[16/9] overflow-hidden rounded-[20px] border border-[#333333] bg-[#1c1c1c]">
              <img
                src="/images/mobile-play.jpg"
                alt="Playing cloud games live on a smartphone"
                className="shot-img h-full w-full object-cover"
              />
              <figcaption className="absolute bottom-4 left-4 rounded-full border border-white/15 bg-[#171717]/80 px-4 py-1.5 text-[12px] font-medium text-white backdrop-blur-md">
                Instant browser play on mobile
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 5. WALKTHROUGH (#how — Pinned on Desktop >=1024px, Stack Mobile) */}
      {/* ================================================================ */}
      <section
        id="how"
        data-walk
        className="walk scroll-mt-24 border-t border-[#333333] bg-[#171717]"
      >
        <div className="wrap py-20 sm:py-28">
          <div className="mb-12 max-w-[38rem]">
            <h2
              data-reveal
              className="font-display text-[clamp(2rem,4.6vw,3.5rem)] font-medium leading-[1.05] tracking-[-0.03em] text-white"
            >
              <MaskedLines lines={["From payment to playing,", "in four steps."]} />
            </h2>
            <p className="mt-4 text-[clamp(1.0625rem,1.5vw,1.25rem)] leading-[1.5] text-[#d1d1d1]">
              No console to buy, no APK to install. Everything runs directly
              through your browser and local Nepalese wallets.
            </p>
          </div>

          {/* Desktop Pinned Walkthrough (exact Marksverse choreography) */}
          <div className="walk-pinned">
            <div className="relative">
              <div className="walk-rail" aria-hidden="true">
                <div className="walk-rail-fill" data-walk-fill />
              </div>
              <ol className="space-y-1">
                {WALK_STEPS.map((step, i) => (
                  <li
                    key={step.title}
                    data-walk-step
                    data-state={i === 0 ? "active" : "ahead"}
                    className="walk-step"
                  >
                    <span className="walk-dot tabular" aria-hidden="true">
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="m-0 font-display text-[22px] font-medium leading-[1.25]">
                        {step.title}
                      </h3>
                      <p className="walk-body">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="walk-window">
              <div className="flex h-10 items-center justify-between border-b border-[#333333] px-4">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#333333]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#333333]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#333333]" />
                </div>
                <span className="tabular font-mono text-[11px] text-[#a3a3a3]">
                  Step <span data-walk-count>1</span> / 4
                </span>
              </div>

              <div className="walk-window-body">
                {/* Screen 1 */}
                <div
                  data-walk-screen
                  data-state="active"
                  className="walk-screen flex flex-col justify-center"
                >
                  <p className="mb-4 text-[12px] uppercase tracking-widest text-[#8ee8f5]">
                    Choose Time Pack
                  </p>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { name: "30 Mins", price: "NPR 50", active: false },
                      { name: "1 Hour", price: "NPR 90", active: true },
                      { name: "2 Hours", price: "NPR 160", active: false },
                    ].map((p) => (
                      <div
                        key={p.name}
                        className={`rounded-[14px] border p-4 text-center ${
                          p.active
                            ? "border-[#00b8d4] bg-[#00b8d4]/15"
                            : "border-[#333333] bg-[#262626]/60"
                        }`}
                      >
                        <p className="text-[12px] text-[#d1d1d1]">{p.name}</p>
                        <p className="tabular mt-1.5 font-display text-[18px] font-semibold text-white">
                          {p.price}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Screen 2 */}
                <div
                  data-walk-screen
                  data-state="ahead"
                  className="walk-screen flex flex-col justify-center space-y-3 text-[14px]"
                >
                  <p className="text-[12px] uppercase tracking-widest text-[#8ee8f5]">
                    Checkout Summary
                  </p>
                  <div className="flex justify-between border-b border-[#333333] pb-2.5">
                    <span className="text-[#a3a3a3]">Package</span>
                    <span className="font-medium text-white">1 Hour</span>
                  </div>
                  <div className="flex justify-between border-b border-[#333333] pb-2.5">
                    <span className="text-[#a3a3a3]">Payment</span>
                    <span className="font-medium text-white">
                      Khalti / eSewa / Fonepay
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#a3a3a3]">Total</span>
                    <span className="tabular font-semibold text-[#8ee8f5]">
                      NPR 90
                    </span>
                  </div>
                  <div className="mt-2 flex h-11 items-center justify-center rounded-[10px] bg-[#00b8d4] text-[13px] font-semibold text-[#061418]">
                    Submit Transaction Reference
                  </div>
                </div>

                {/* Screen 3 */}
                <div
                  data-walk-screen
                  data-state="ahead"
                  className="walk-screen flex flex-col justify-center space-y-3 text-[14px]"
                >
                  <p className="text-[12px] uppercase tracking-widest text-[#8ee8f5]">
                    Waiting Room
                  </p>
                  <div className="flex items-center justify-between border-b border-[#333333] pb-2.5">
                    <span className="text-[#a3a3a3]">Payment check</span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#10b981]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#10b981]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" />
                      Confirmed
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-[#333333] pb-2.5">
                    <span className="text-[#a3a3a3]">Console status</span>
                    <span className="font-medium text-white">Ready to launch</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a3a3a3]">Access link</span>
                    <span className="font-mono text-[12px] text-[#8ee8f5]">
                      Private browser stream
                    </span>
                  </div>
                </div>

                {/* Screen 4 — Scrubbed Countdown Clock */}
                <div
                  data-walk-screen
                  data-state="ahead"
                  className="walk-screen flex flex-col items-center justify-center text-center"
                >
                  <p className="text-[12px] uppercase tracking-widest text-[#8ee8f5]">
                    Session Active
                  </p>
                  <p
                    data-walk-clock
                    data-minutes="60"
                    className="walk-clock tabular mt-3 font-mono text-white"
                  >
                    60:00
                  </p>
                  <div className="mt-5 h-1.5 w-full max-w-[260px] overflow-hidden rounded-full bg-[#2e2e2e]">
                    <div
                      data-walk-clock-fill
                      className="h-full origin-left bg-[#00b8d4]"
                      style={{ transform: "scaleX(0)" }}
                    />
                  </div>
                  <p className="mt-3 text-[13px] text-[#a3a3a3]">
                    Server-synced countdown · Fullscreen browser stream
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile / Tablet Stacked Walkthrough (< 1024px) */}
          <div data-rows className="walk-stack space-y-10">
            {WALK_STEPS.map((step, i) => (
              <div
                key={step.title}
                className="rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-6"
              >
                <span className="tabular font-display text-[13px] font-medium text-[#8ee8f5]">
                  0{i + 1}
                </span>
                <h3 className="mt-1.5 font-display text-[24px] font-medium leading-[1.2] text-white">
                  {step.title}
                </h3>
                <p className="mt-2 text-[15px] leading-[1.6] text-[#d1d1d1]">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 6. TWO WAYS TO PLAY (#devices)                                   */}
      {/* ================================================================ */}
      <section className="border-t border-[#333333] bg-[#171717] py-20 sm:py-28">
        <div className="wrap">
          <h2
            data-reveal
            className="mb-10 font-display text-[clamp(2rem,4.6vw,3.5rem)] font-medium leading-[1.05] tracking-[-0.03em] text-white"
          >
            <MaskedLines lines={["Two ways to play."]} />
          </h2>

          <div data-rows className="grid gap-5 md:grid-cols-2">
            <a
              href="#checkout"
              className="device-card group flex min-h-[220px] flex-col justify-between p-[clamp(24px,3vw,36px)]"
            >
              <div>
                <Smartphone className="h-7 w-7 text-[#8ee8f5]" />
                <h3 className="mt-5 font-display text-[24px] font-medium text-white">
                  Android &amp; iPhone
                </h3>
                <p className="mt-2 max-w-[34ch] text-[15px] leading-[1.5] text-[#d1d1d1]">
                  Open Chrome or Safari, rotate sideways, tap Fullscreen, and
                  play anywhere with Wi-Fi or 4G/5G.
                </p>
              </div>
              <span className="mt-6 inline-flex items-center gap-1.5 text-[14px] font-medium text-[#8ee8f5]">
                Start on mobile <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </span>
            </a>

            <Link
              href="/book"
              className="device-card group flex min-h-[220px] flex-col justify-between p-[clamp(24px,3vw,36px)]"
            >
              <div>
                <Monitor className="h-7 w-7 text-[#8ee8f5]" />
                <h3 className="mt-5 font-display text-[24px] font-medium text-white">
                  Windows &amp; Mac Laptop
                </h3>
                <p className="mt-2 max-w-[34ch] text-[15px] leading-[1.5] text-[#d1d1d1]">
                  Reserve an advance slot and stream full-resolution gameplay
                  right inside any desktop browser tab.
                </p>
              </div>
              <span className="mt-6 inline-flex items-center gap-1.5 text-[14px] font-medium text-[#8ee8f5]">
                Pre-book a slot <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 7. WHAT YOU NEED + LIVE STATUS (#need, alternating #1c1c1c band) */}
      {/* ================================================================ */}
      <section
        id="need"
        className="scroll-mt-24 border-t border-[#333333] bg-[#1c1c1c] py-20 sm:py-28"
      >
        <div className="wrap space-y-16">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-20">
            <div>
              <h2
                data-reveal
                className="font-display text-[clamp(2rem,4.6vw,3.5rem)] font-medium leading-[1.05] tracking-[-0.03em] text-white"
              >
                <MaskedLines lines={["Four things on", "your side."]} />
              </h2>
              <p className="mt-4 max-w-[28em] text-[17px] leading-[1.5] text-[#d1d1d1]">
                We handle the console and streaming server. All you need is a
                browser and a reliable internet connection.
              </p>
            </div>

            <dl
              data-rows
              className="divide-y divide-[#333333] border-y border-[#333333]"
            >
              {[
                {
                  term: "Internet speed",
                  desc: "15–25 Mbps stable Wi-Fi (5 GHz recommended) or strong 4G/5G.",
                },
                {
                  term: "Modern browser",
                  desc: "Chrome on Android, Safari on iPhone/iPad, or any desktop browser.",
                },
                {
                  term: "Local wallet",
                  desc: "Khalti, eSewa, Fonepay, or mobile banking app for instant QR payment.",
                },
                {
                  term: "Landscape mode",
                  desc: "Rotate your phone sideways and tap Fullscreen once approved.",
                },
              ].map((row) => (
                <div
                  key={row.term}
                  className="grid gap-2 py-6 sm:grid-cols-[13rem_1fr] sm:items-baseline"
                >
                  <dt className="font-display text-[20px] font-medium leading-[28px] text-white">
                    {row.term}
                  </dt>
                  <dd className="text-[15px] leading-[1.55] text-[#d1d1d1]">
                    {row.desc}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Embedded real-time Connection Test & Live Gaming Activity */}
          <div className="space-y-6">
            <ConnectionTestCard />
            <LiveGamingActivity />
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 8. EDITORIAL PRICING (#price — Giant Numeral Split)              */}
      {/* ================================================================ */}
      <section
        id="price"
        className="scroll-mt-24 border-t border-[#333333] bg-[#171717] py-20 sm:py-28"
      >
        <div className="wrap grid gap-12 lg:grid-cols-2 lg:items-end lg:gap-20">
          <div>
            <p className="text-[13px] font-medium uppercase tracking-[0.16em] text-[#8ee8f5]">
              Popular package
            </p>
            <p
              data-price
              className="tabular mt-2 font-display text-[clamp(3.25rem,8.2vw,6rem)] font-medium leading-none tracking-[-0.04em] text-white"
            >
              <MaskedChars text="NPR 90" />
            </p>
            <p className="mt-2 font-display text-[clamp(1.75rem,3vw,2.5rem)] font-medium tracking-[-0.02em] text-[#a3a3a3]">
              for 1 full hour.
            </p>
            <p className="mt-4 max-w-[30em] text-[15px] text-[#d1d1d1]">
              Simple pay-per-session pricing in Nepalese Rupees. No monthly
              subscription, no console purchase, no hidden charges.
            </p>
          </div>

          <div
            data-rows
            className="divide-y divide-[#333333] border-y border-[#333333]"
          >
            {packages.map((pkg, idx) => {
              const isSelected = pkg.id === selectedPackage?.id;
              const isPopular = pkg.duration_minutes === 60 || idx === 1;
              const isBestValue = pkg.duration_minutes >= 120 || idx === 2;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => selectPackageAndScroll(pkg.id)}
                  className={`flex w-full items-center justify-between gap-4 py-5 text-left transition hover:bg-[#1c1c1c] sm:px-3 ${
                    isSelected ? "bg-[#1c1c1c]" : ""
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-[20px] font-medium text-white">
                        {pkg.name}
                      </span>
                      {isPopular && (
                        <span className="rounded-md bg-[#00b8d4] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#061418]">
                          Popular
                        </span>
                      )}
                      {isBestValue && !isPopular && (
                        <span className="rounded-md border border-[#10b981]/50 bg-[#10b981]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#10b981]">
                          Best Value
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[13px] text-[#a3a3a3]">
                      {formatDurationLabel(pkg.duration_minutes)} · Direct
                      browser session
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tabular font-display text-[22px] font-medium text-white">
                      {formatNpr(pkg.price_npr)}
                    </span>
                    <ArrowRight className="h-4 w-4 text-[#8ee8f5]" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 9. CHECKOUT & QR PAYMENT (#checkout — 100% Preserved Logic)      */}
      {/* ================================================================ */}
      <section
        id="checkout"
        className="scroll-mt-24 border-t border-[#333333] bg-[#1c1c1c] py-20 sm:py-28"
      >
        <div className="wrap">
          <div className="mb-12 grid gap-4 lg:grid-cols-2 lg:items-end">
            <h2
              data-reveal
              className="font-display text-[clamp(2rem,4.6vw,3.5rem)] font-medium leading-[1.05] tracking-[-0.03em] text-white"
            >
              <MaskedLines lines={["Book your session now."]} />
            </h2>
            <p className="max-w-[34em] text-[16px] text-[#d1d1d1]">
              Scan the Khalti, eSewa, or Fonepay QR, submit your reference code,
              and stay on the next page to launch automatically once verified.
            </p>
          </div>

          <form
            data-rows
            onSubmit={handleSubmit}
            className="grid gap-6 lg:grid-cols-12 lg:items-start"
          >
            {/* QR Card */}
            <div className="rounded-[20px] border border-[#333333] bg-[#171717] p-6 lg:col-span-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-display text-[18px] font-medium text-white">
                  Khalti / eSewa / Fonepay QR
                </h3>
                <span className="rounded-md bg-[#10b981]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#10b981]">
                  Verified
                </span>
              </div>

              <div className="flex flex-col items-center rounded-[14px] border border-[#333333] bg-[#111111] p-5 text-center">
                {qrImageUrl ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setQrModalOpen(true)}
                      className="group relative overflow-hidden rounded-xl border-4 border-white bg-white p-2 transition hover:scale-[1.02]"
                      aria-label="Enlarge payment QR code"
                    >
                      <img
                        src={qrImageUrl}
                        alt="eSewa / Fonepay Payment QR Code"
                        className="h-52 w-52 object-contain sm:h-60 sm:w-60"
                      />
                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/85 px-2.5 py-1 text-[11px] font-medium text-white">
                        <Maximize2 className="h-3 w-3" />
                        Zoom
                      </span>
                    </button>
                    <p className="mt-3.5 text-[12px] text-[#a3a3a3]">
                      Tap to enlarge or screenshot to scan from your wallet app.
                    </p>
                  </>
                ) : null}

                {selectedPackage && (
                  <div className="mt-5 flex w-full items-center justify-between rounded-[10px] border border-[#00b8d4]/40 bg-[#00b8d4]/10 px-4 py-3">
                    <span className="text-[13px] text-[#d1d1d1]">
                      Payable ({selectedPackage.name})
                    </span>
                    <span className="tabular font-display text-[22px] font-semibold text-white">
                      {formatNpr(selectedPackage.price_npr)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Form Card */}
            <div className="rounded-[20px] border border-[#333333] bg-[#171717] p-6 sm:p-8 lg:col-span-7">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-[20px] font-medium text-white">
                  Submit payment details
                </h3>
                {packages.length > 0 && (
                  <select
                    value={selectedPackageId}
                    onChange={(e) => setSelectedPackageId(e.target.value)}
                    aria-label="Selected package"
                    className="h-10 rounded-[10px] border border-[#5c5c5c] bg-[#111111] px-3 text-[13px] font-medium text-white outline-none focus:border-[#00b8d4]"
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
                      className="mb-1.5 block text-[12px] font-medium text-[#d1d1d1]"
                    >
                      Player Name *
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a3a3a3]" />
                      <input
                        id="player_name"
                        name="player_name"
                        type="text"
                        required
                        maxLength={80}
                        value={playerName}
                        onChange={(e) => setPlayerName(e.target.value)}
                        placeholder="e.g. Aarav Shrestha"
                        className="h-12 w-full rounded-[10px] border border-[#333333] bg-[#111111] pl-10 pr-4 text-[14px] text-white placeholder-[#666666] outline-none transition focus:border-[#00b8d4]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="player_phone"
                      className="mb-1.5 block text-[12px] font-medium text-[#d1d1d1]"
                    >
                      Phone Number *
                    </label>
                    <div className="relative">
                      <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a3a3a3]" />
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
                        className="h-12 w-full rounded-[10px] border border-[#333333] bg-[#111111] pl-10 pr-4 text-[14px] text-white placeholder-[#666666] outline-none transition focus:border-[#00b8d4]"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="transaction_id"
                    className="mb-1.5 block text-[12px] font-medium text-[#d1d1d1]"
                  >
                    Transaction ID / Reference Code *
                  </label>
                  <div className="relative">
                    <Hash className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a3a3a3]" />
                    <input
                      id="transaction_id"
                      name="transaction_id"
                      type="text"
                      required
                      maxLength={100}
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value)}
                      placeholder="e.g. 0009X8Y7Z or Fonepay PRN"
                      className="h-12 w-full rounded-[10px] border border-[#333333] bg-[#111111] pl-10 pr-4 font-mono text-[14px] text-white placeholder-[#666666] outline-none transition focus:border-[#00b8d4]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-[12px] font-medium text-[#d1d1d1]">
                    Payment Screenshot{" "}
                    <span className="text-[#a3a3a3]">(optional)</span>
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
                    <div className="flex items-center gap-3 rounded-[10px] border border-[#10b981]/40 bg-[#10b981]/10 p-3">
                      <img
                        src={screenshotPreview}
                        alt="Payment proof preview"
                        className="h-16 w-16 rounded-lg object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-white">
                          {screenshotFile?.name}
                        </p>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#8ee8f5] hover:underline"
                        >
                          <Upload className="h-3 w-3" />
                          Change image
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={clearScreenshot}
                        aria-label="Remove screenshot"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#333333] text-[#a3a3a3] hover:text-white"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex w-full flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-[#5c5c5c] bg-[#111111] px-4 py-6 text-center transition hover:border-[#00b8d4]"
                    >
                      <ImagePlus className="h-5 w-5 text-[#8ee8f5]" />
                      <span className="text-[13px] font-medium text-[#d1d1d1]">
                        Tap to upload screenshot (PNG / JPG / WebP)
                      </span>
                    </button>
                  )}
                </div>

                {pcStatus === "in_use" && (
                  <div className="flex items-start gap-2.5 rounded-[10px] border border-amber-500/35 bg-amber-500/10 p-3.5 text-[12px] text-amber-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      The PS5 console is currently in use. Submit now to queue
                      up or{" "}
                      <Link href="/book" className="underline">
                        pre-book a later slot
                      </Link>
                      .
                    </span>
                  </div>
                )}

                {pcStatus === "offline" && (
                  <div className="flex items-start gap-2.5 rounded-[10px] border border-rose-500/35 bg-rose-500/10 p-3.5 text-[12px] text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>
                      The PS5 console appears offline right now. Check back soon
                      or reserve a slot on{" "}
                      <Link href="/book" className="underline">
                        Book Time
                      </Link>
                      .
                    </span>
                  </div>
                )}

                {submitError && (
                  <div className="flex items-start gap-2.5 rounded-[10px] border border-rose-500/40 bg-rose-500/15 p-3.5 text-[13px] text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || !selectedPackage}
                  className="brand-btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-[10px] text-[14px] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Submitting booking...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      I Have Paid — Submit Booking
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 10. STRAIGHT ANSWERS FAQ (#questions)                            */}
      {/* ================================================================ */}
      <FaqSection />

      {/* ================================================================ */}
      {/* 11. FULL-BLEED SOLID BRAND CTA BAND (#download clip-path scrub)  */}
      {/* ================================================================ */}
      <section
        id="download"
        className="bg-[#00b8d4] py-20 text-[#061418] sm:py-24"
      >
        <div className="wrap flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[30rem]">
            <h2
              data-reveal
              className="font-display text-[clamp(2rem,4.6vw,3.5rem)] font-medium leading-[1.05] tracking-[-0.03em] text-[#061418]"
            >
              <MaskedLines lines={["Pick a pack. Scan QR.", "Play."]} />
            </h2>
            <p className="mt-3 text-[16px] leading-[1.5] text-[#082c34]">
              Pay locally with Khalti, eSewa, or Fonepay in NPR and launch
              straight into your session on any mobile or desktop browser.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a
              href="#checkout"
              data-magnetic
              className="inline-flex h-12 items-center justify-center rounded-[10px] bg-[#171717] px-6 text-[14px] font-medium text-white transition hover:bg-[#262626]"
            >
              Start playing now
            </a>
            <Link
              href="/book"
              data-magnetic
              className="inline-flex h-12 items-center justify-center rounded-[10px] border border-[#061418]/40 px-6 text-[14px] font-medium text-[#061418] transition hover:border-[#061418]"
            >
              Pre-book a slot
            </Link>
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 12. EDITORIAL FOOTER + GIANT WORDMARK (NO Admin Link)            */}
      {/* ================================================================ */}
      <footer className="bg-[#171717] pb-24 pt-16 sm:pb-8">
        <div className="wrap">
          <div className="flex flex-col justify-between gap-8 border-b border-[#333333] pb-10 md:flex-row md:items-start">
            <div className="max-w-[42em] space-y-3">
              <img
                src="/images/logo-full.png"
                alt="CloudRig Nepal"
                className="h-16 w-auto object-contain"
              />
              <p className="text-[12px] leading-[1.6] text-[#a3a3a3]">
                CloudRig Nepal is an independent cloud PS5 gaming rental service
                operated in Nepal. Not affiliated with, endorsed by, or
                sponsored by Sony Interactive Entertainment or any third-party
                game publishers or trademark owners.
              </p>
            </div>

            <div className="flex max-w-[30em] flex-wrap gap-x-6 gap-y-2 text-[13px] text-[#d1d1d1]">
              <a href="#game" className="hover:text-white">
                The experience
              </a>
              <a href="#how" className="hover:text-white">
                How it works
              </a>
              <a href="#need" className="hover:text-white">
                What you need
              </a>
              <a href="#price" className="hover:text-white">
                Price
              </a>
              <a href="#questions" className="hover:text-white">
                Questions
              </a>
              <Link href="/book" className="hover:text-white">
                Book time
              </Link>
              <Link href="/login" className="hover:text-white">
                Sign in
              </Link>
              <Link href="/privacy" className="hover:text-white">
                Privacy
              </Link>
              <Link href="/terms" className="hover:text-white">
                Terms
              </Link>
            </div>
          </div>

          {/* Giant Marksverse-style footer wordmark with char reveal */}
          <div className="footer-wordmark-wrap pt-6 text-center">
            <p
              data-wordmark
              className="footer-wordmark-text font-display"
            >
              <MaskedChars text="CloudRig" />
            </p>
          </div>
        </div>
      </footer>

      {/* Floating Resume Active/Pending Session Pill */}
      <ResumeSessionBanner />

      {/* Mobile Bottom Action Dock */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#333333] bg-[#171717]/95 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-md sm:hidden">
        <div className="flex items-center gap-2.5">
          <a
            href="#checkout"
            className="brand-btn-primary inline-flex h-11 flex-1 items-center justify-center rounded-[10px] text-[13px]"
          >
            Start Playing
          </a>
          <Link
            href="/book"
            className="inline-flex h-11 flex-1 items-center justify-center rounded-[10px] border border-[#5c5c5c] bg-transparent text-[13px] font-medium text-white"
          >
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
            className="relative w-full max-w-sm rounded-[20px] border border-[#333333] bg-[#1c1c1c] p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setQrModalOpen(false)}
              aria-label="Close QR modal"
              className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-display text-[20px] font-medium text-white">
              Scan to pay{" "}
              {selectedPackage ? formatNpr(selectedPackage.price_npr) : ""}
            </h3>
            <p className="mt-1 text-[12px] text-[#a3a3a3]">
              eSewa / Fonepay / Mobile Banking
            </p>
            <div className="mx-auto mt-5 inline-block rounded-xl bg-white p-3.5">
              <img
                src={qrImageUrl}
                alt="Payment QR Code Full Size"
                className="h-64 w-64 object-contain sm:h-72 sm:w-72"
              />
            </div>
            <p className="mt-4 text-[12px] text-[#a3a3a3]">
              Screenshot this QR to scan from your wallet app on the same phone.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
