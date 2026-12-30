"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Gamepad2,
  Gauge,
  Hash,
  ImagePlus,
  Loader2,
  Maximize2,
  Phone,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  User,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { StatusBadge } from "./StatusBadge";
import { LiveGamingActivity } from "./LiveGamingActivity";
import { ViceHeroArt } from "./ViceHeroArt";
import { ConnectionTestCard } from "./ConnectionTestCard";
import { formatDurationLabel, formatNpr } from "@/lib/format";
import type { PackageRow, PcStatus, PublicStatusResponse } from "@/lib/types";

interface CustomerBookingAppProps {
  initialData: PublicStatusResponse | null;
}

export function CustomerBookingApp({ initialData }: CustomerBookingAppProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  // Booking form state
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
      if (!res.ok) {
        throw new Error("Could not refresh PC status");
      }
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
    if (!initialData) {
      void fetchStatus();
    }
    const pollId = window.setInterval(() => {
      void fetchStatus();
    }, 5000);
    return () => window.clearInterval(pollId);
  }, [fetchStatus, initialData]);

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
      if (screenshotFile) {
        formData.append("screenshot", screenshotFile);
      }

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

  const highestDuration = packages.reduce(
    (max, p) => Math.max(max, p.duration_minutes),
    0
  );

  return (
    <div className="gaming-grid-bg min-h-[100dvh]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#05070c]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 via-teal-400 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/25">
              <Gamepad2 className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-lg font-bold leading-none tracking-tight text-white">
                CloudRig<span className="text-emerald-400">.np</span>
              </p>
              <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                Nepal Cloud Gaming
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {loadingStatus ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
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
            <Link
              href="/book"
              className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
            >
              Book Time
            </Link>
            <Link
              href="/login"
              className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-white/20 hover:bg-white/10 hover:text-white"
            >
              Sign In
            </Link>
            <Link
              href="/admin"
              className="hidden rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-white/20 hover:bg-white/10 hover:text-white sm:inline-flex"
            >
              Admin
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6 sm:pt-8">
        {/* Cinematic Vice-City Inspired Hero Banner (marksverse-style layout) */}
        <section className="relative mb-8 overflow-hidden rounded-[2rem] border border-white/15 px-5 py-12 text-center shadow-2xl shadow-black/70 sm:mb-10 sm:px-10 sm:py-16">
          <ViceHeroArt />

          <div className="relative z-10">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#ff7a45]/40 bg-black/45 px-4 py-1.5 text-xs font-semibold text-[#ffe0cc] backdrop-blur-md">
              <Sparkles className="h-3.5 w-3.5 text-[#ff7a45]" />
              <span>Direct Launch • Zero App Install • Real Gaming PC</span>
            </div>

            <h1 className="mx-auto max-w-3xl font-display text-4xl font-extrabold leading-[1.06] tracking-tight text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)] sm:text-6xl">
              Play{" "}
              <span className="vice-gradient-text">Next-Gen PC Games</span>{" "}
              on Your Phone
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-200/90 drop-shadow sm:text-base">
              Skip consoles and downloads. Book a slot in NPR via eSewa, Fonepay
              or Khalti and launch directly into the game fullscreen right inside
              Chrome or Safari.
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/book"
                className="vice-btn-primary inline-flex h-12 items-center gap-2 rounded-2xl px-6 font-display text-sm font-extrabold uppercase tracking-wide transition active:scale-[0.98]"
              >
                <Zap className="h-4 w-4" />
                BOOK YOUR GAMING TIME
              </Link>
              <Link
                href="/login"
                className="inline-flex h-12 items-center gap-2 rounded-2xl border border-white/25 bg-black/45 px-5 text-sm font-semibold text-white backdrop-blur-md transition hover:border-[#00e5ff]/60 hover:bg-black/65"
              >
                Continue with Google
              </Link>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <StatusBadge
                status={pcStatus}
                remainingSeconds={remainingSeconds}
              />
            </div>

            {statusError && (
              <p className="mt-2.5 text-xs text-amber-300">{statusError}</p>
            )}

            {/* Feature Highlights Strip */}
            <div className="mx-auto mt-7 flex max-w-2xl flex-wrap items-center justify-center gap-2 text-[11px] font-semibold text-slate-100 sm:gap-3 sm:text-xs">
              {[
                { icon: Gauge, text: "Direct 60 FPS WebRTC" },
                { icon: Wallet, text: "eSewa • Fonepay • Khalti" },
                { icon: Smartphone, text: "Android, iPhone & PC" },
                { icon: ShieldCheck, text: "Private Locked Session" },
              ].map((item) => (
                <span
                  key={item.text}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-3 py-1.5 backdrop-blur-md"
                >
                  <item.icon className="h-3.5 w-3.5 text-[#00e5ff]" />
                  {item.text}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Built-in Connection & Ping Check Tool */}
        <ConnectionTestCard />

        {/* Real-Time Live Gaming Activity & PC Availability */}
        <LiveGamingActivity />

        {/* How it works 3-step cards */}
        <section className="mb-8 grid grid-cols-3 gap-2.5 sm:mb-10 sm:gap-4">
          {[
            {
              num: "01",
              icon: QrCode,
              label: "Scan & Pay",
              sub: "eSewa / Fonepay",
            },
            {
              num: "02",
              icon: ShieldCheck,
              label: "Quick Approve",
              sub: "Usually under 1 min",
            },
            {
              num: "03",
              icon: Gamepad2,
              label: "Play Live",
              sub: "Fullscreen in browser",
            },
          ].map((step) => (
            <div
              key={step.num}
              className="glass-card-subtle flex flex-col items-center rounded-2xl px-2.5 py-3.5 text-center transition hover:border-white/15 sm:flex-row sm:gap-3.5 sm:px-5 sm:py-4 sm:text-left"
            >
              <div className="relative mb-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-500/10 text-emerald-300 sm:mb-0 sm:h-11 sm:w-11">
                <step.icon className="h-5 w-5" />
                <span className="absolute -right-1.5 -top-1.5 rounded-md bg-slate-900 px-1 py-0.5 font-mono text-[9px] font-bold text-cyan-300 ring-1 ring-white/10">
                  {step.num}
                </span>
              </div>
              <div>
                <p className="font-display text-xs font-bold text-white sm:text-sm">
                  {step.label}
                </p>
                <p className="text-[10px] text-slate-400 sm:text-xs">
                  {step.sub}
                </p>
              </div>
            </div>
          ))}
        </section>

        {/* Main Booking Grid */}
        <form
          onSubmit={handleSubmit}
          className="grid gap-6 lg:grid-cols-12 lg:items-start"
        >
          {/* Left Column: Package Selection + QR Preview */}
          <div className="space-y-6 lg:col-span-5">
            {/* Step 1: Select Package */}
            <div className="glass-card rounded-3xl p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-white">
                  1. Choose Time Pack
                </h2>
                <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  NPR
                </span>
              </div>

              {packages.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.03] p-6 text-center text-sm text-slate-400">
                  {loadingStatus
                    ? "Loading packages..."
                    : "No active packages available right now."}
                </div>
              ) : (
                <div className="space-y-3">
                  {packages.map((pkg, idx) => {
                    const isSelected = pkg.id === selectedPackage?.id;
                    const isPopular = idx === 1 || pkg.duration_minutes === 60;
                    const isBestValue =
                      packages.length > 1 &&
                      pkg.duration_minutes === highestDuration &&
                      !isPopular;
                    const perMin = (
                      pkg.price_npr / pkg.duration_minutes
                    ).toFixed(1);

                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => setSelectedPackageId(pkg.id)}
                        className={`group relative flex w-full items-center justify-between rounded-2xl border p-4 text-left transition-all active:scale-[0.99] ${
                          isSelected
                            ? "border-emerald-400 bg-gradient-to-r from-emerald-500/15 to-cyan-500/10 shadow-[0_0_28px_-6px_rgba(16,185,129,0.45)]"
                            : "border-white/10 bg-black/30 hover:border-white/25 hover:bg-white/[0.04]"
                        }`}
                      >
                        <div className="flex items-center gap-3.5">
                          <div
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                              isSelected
                                ? "border-emerald-300 bg-emerald-400 text-slate-950"
                                : "border-slate-600 bg-transparent group-hover:border-slate-400"
                            }`}
                          >
                            {isSelected && (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-base font-bold text-white">
                                {pkg.name}
                              </span>
                              {isPopular && (
                                <span className="rounded-full bg-cyan-400/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-cyan-200 ring-1 ring-cyan-400/30">
                                  Popular
                                </span>
                              )}
                              {isBestValue && (
                                <span className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-200 ring-1 ring-emerald-400/30">
                                  Best Value
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                              <Clock className="h-3 w-3" />
                              {formatDurationLabel(pkg.duration_minutes)} • Rs{" "}
                              {perMin}/min
                            </p>
                          </div>
                        </div>

                        <div className="text-right">
                          <p
                            className={`font-display text-xl font-bold tabular-nums ${
                              isSelected ? "text-emerald-300" : "text-white"
                            }`}
                          >
                            {formatNpr(pkg.price_npr)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Step 2: QR Code Payment Preview */}
            <div className="glass-card rounded-3xl p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-white">
                  2. Scan & Pay
                </h2>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    eSewa
                  </span>
                  <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
                    Fonepay
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center rounded-2xl border border-white/10 bg-black/40 p-5 text-center">
                {qrImageUrl ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setQrModalOpen(true)}
                      className="group relative overflow-hidden rounded-2xl border-4 border-white bg-white p-2.5 shadow-2xl shadow-black/60 transition hover:scale-[1.02]"
                      aria-label="Enlarge payment QR code"
                    >
                      <img
                        src={qrImageUrl}
                        alt="eSewa / Fonepay Payment QR Code"
                        className="h-52 w-52 object-contain sm:h-56 sm:w-56"
                      />
                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-slate-900/90 px-2.5 py-1 text-[10px] font-semibold text-white shadow backdrop-blur">
                        <Maximize2 className="h-3 w-3" />
                        Zoom
                      </span>
                    </button>
                    <p className="mt-3.5 text-xs text-slate-400">
                      Tap QR to enlarge or screenshot it to scan in eSewa,
                      Khalti, or your banking app.
                    </p>
                  </>
                ) : (
                  <div className="flex h-48 w-full flex-col items-center justify-center rounded-xl border border-dashed border-amber-500/30 bg-amber-500/5 px-4 text-center">
                    <QrCode className="mb-2 h-10 w-10 text-amber-400/80" />
                    <p className="text-sm font-medium text-amber-200">
                      Payment QR Not Set Yet
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Admin: set{" "}
                      <code className="text-amber-300">qr_image_url</code> in{" "}
                      <code className="text-amber-300">/admin</code>.
                    </p>
                  </div>
                )}

                {selectedPackage && (
                  <div className="mt-4 flex w-full items-center justify-between rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3">
                    <span className="text-xs font-medium text-emerald-200">
                      Pay Exact ({selectedPackage.name})
                    </span>
                    <span className="font-display text-lg font-bold tabular-nums text-emerald-300">
                      {formatNpr(selectedPackage.price_npr)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Checkout Details Form */}
          <div className="lg:col-span-7">
            <div className="glass-card rounded-3xl p-5 sm:p-7">
              <div className="mb-6">
                <h2 className="font-display text-xl font-bold text-white">
                  3. Confirm Your Payment
                </h2>
                <p className="mt-1 text-xs text-slate-400 sm:text-sm">
                  Fill in your payment reference so we can approve and launch
                  your game right away.
                </p>
              </div>

              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="player_name"
                      className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-300"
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
                        className="h-12 w-full rounded-xl border border-white/12 bg-black/45 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="player_phone"
                      className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-300"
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
                        placeholder="e.g. 98XXXXXXXX"
                        className="h-12 w-full rounded-xl border border-white/12 bg-black/45 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="transaction_id"
                    className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-300"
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
                      className="h-12 w-full rounded-xl border border-white/12 bg-black/45 pl-10 pr-4 font-mono text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    Copy the Reference Code or Transaction ID from your eSewa /
                    Fonepay receipt.
                  </p>
                </div>

                {/* Screenshot Upload */}
                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-300">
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
                    <div className="flex items-center gap-3.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/10 p-3">
                      <img
                        src={screenshotPreview}
                        alt="Payment proof preview"
                        className="h-20 w-20 rounded-xl border border-white/10 object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">
                          {screenshotFile?.name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {screenshotFile
                            ? `${(screenshotFile.size / 1024).toFixed(0)} KB`
                            : ""}
                        </p>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                        >
                          <Upload className="h-3 w-3" />
                          Change image
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={clearScreenshot}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/50 text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300"
                        aria-label="Remove screenshot"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="group flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 bg-black/35 px-4 py-8 text-center transition hover:border-emerald-400/50 hover:bg-emerald-500/5 active:scale-[0.99]"
                    >
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-emerald-300 transition group-hover:scale-105 group-hover:bg-emerald-500/15">
                        <ImagePlus className="h-5 w-5" />
                      </div>
                      <span className="text-sm font-semibold text-slate-200">
                        Tap to upload payment screenshot
                      </span>
                      <span className="text-xs text-slate-500">
                        PNG, JPG or WebP — max 5 MB
                      </span>
                    </button>
                  )}
                </div>

                {/* PC Notice when In Use or Offline */}
                {pcStatus === "in_use" && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <span>
                      The PC is currently in use. You can still submit your
                      booking now — admin will approve your timer as soon as the
                      current session ends.
                    </span>
                  </div>
                )}

                {pcStatus === "offline" && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-400/25 bg-rose-500/10 p-3.5 text-xs leading-relaxed text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                    <span>
                      The gaming PC appears offline right now. Your booking can
                      still be queued for when it comes online.
                    </span>
                  </div>
                )}

                {submitError && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-400/40 bg-rose-500/15 p-3.5 text-sm text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                    <span>{submitError}</span>
                  </div>
                )}

                {/* Order Summary & Submit */}
                <div className="rounded-2xl border border-white/10 bg-black/45 p-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-400">Selected Pack</span>
                    <span className="font-semibold text-white">
                      {selectedPackage
                        ? `${selectedPackage.name} (${formatDurationLabel(
                            selectedPackage.duration_minutes
                          )})`
                        : "—"}
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between border-t border-white/10 pt-3">
                    <span className="text-sm font-medium text-slate-300">
                      Total Paid
                    </span>
                    <span className="font-display text-2xl font-bold tabular-nums text-emerald-300">
                      {selectedPackage
                        ? formatNpr(selectedPackage.price_npr)
                        : "Rs 0"}
                    </span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !selectedPackage}
                  className="btn-primary-gradient flex h-14 w-full items-center justify-center gap-2 rounded-2xl font-display text-base font-bold transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      Submitting Booking...
                    </>
                  ) : (
                    <>
                      <Zap className="h-5 w-5" />
                      I Have Paid — Request Game Access
                    </>
                  )}
                </button>

                <p className="text-center text-[11px] text-slate-500">
                  Stay on the next page after submitting — your game opens
                  automatically when approved.
                </p>
              </div>
            </div>
          </div>
        </form>
      </main>

      <footer className="border-t border-white/[0.08] bg-[#06040d]/90 py-8">
        <div className="mx-auto max-w-6xl space-y-3 px-4 text-xs text-slate-400 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Gamepad2 className="h-4 w-4 text-[#ff2e93]" />
              <span className="font-semibold text-white">
                CloudRig.np — Instant Mobile-Browser PC Gaming
              </span>
            </div>
            <div className="flex items-center gap-4">
              <Link href="/book" className="hover:text-[#00e5ff]">
                Book Time
              </Link>
              <Link href="/login" className="hover:text-[#00e5ff]">
                Account
              </Link>
              <Link
                href="/admin"
                className="font-medium text-slate-300 transition hover:text-[#ff7a45]"
              >
                Admin Portal →
              </Link>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            Independent cloud gaming PC rental service operated in Nepal. Not
            affiliated with, endorsed by, or sponsored by any third-party game
            publishers or trademark holders. All trademarks belong to their
            respective owners.
          </p>
        </div>
      </footer>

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
              className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-slate-200 transition hover:bg-white/20"
              aria-label="Close QR modal"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-display text-xl font-bold text-white">
              Scan to Pay{" "}
              {selectedPackage ? formatNpr(selectedPackage.price_npr) : ""}
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              eSewa / Fonepay / Khalti / Mobile Banking
            </p>
            <div className="mx-auto mt-5 inline-block rounded-2xl bg-white p-3.5 shadow-2xl">
              <img
                src={qrImageUrl}
                alt="Payment QR Code Full Size"
                className="h-64 w-64 object-contain sm:h-72 sm:w-72"
              />
            </div>
            <p className="mt-4 text-xs text-slate-400">
              Take a screenshot to scan from your payment app if you are on the
              same phone.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
