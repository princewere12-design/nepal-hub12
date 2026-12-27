"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Gamepad2,
  ImagePlus,
  Loader2,
  Maximize2,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { StatusBadge } from "./StatusBadge";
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

  // Poll /api/status every 5s
  useEffect(() => {
    if (!initialData) {
      void fetchStatus();
    }
    const pollId = window.setInterval(() => {
      void fetchStatus();
    }, 5000);
    return () => window.clearInterval(pollId);
  }, [fetchStatus, initialData]);

  // Smooth local 1-second tick for "free in MM:SS"
  useEffect(() => {
    if (pcStatus !== "in_use" || remainingSeconds <= 0) return;
    const tickId = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(tickId);
  }, [pcStatus, remainingSeconds]);

  // Cleanup screenshot preview URL on unmount / change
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

    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type)) {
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

  return (
    <div className="gaming-grid-bg min-h-[100dvh]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#07080d]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/20">
              <Gamepad2 className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-base font-bold leading-none tracking-tight text-white">
                CloudRig<span className="text-emerald-400">.np</span>
              </p>
              <p className="mt-0.5 text-[10px] font-medium uppercase tracking-widest text-slate-400">
                Mobile Cloud PC
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {loadingStatus ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
                <Loader2 className="h-3 w-3 animate-spin" />
                Checking PC
              </span>
            ) : (
              <StatusBadge
                status={pcStatus}
                remainingSeconds={remainingSeconds}
                compact
              />
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        {/* Hero */}
        <section className="mb-8 text-center sm:mb-10">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-500/25 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>No Moonlight or Tailscale Install Needed</span>
          </div>

          <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-5xl">
            Play PC Games on Your{" "}
            <span className="bg-gradient-to-r from-emerald-400 via-cyan-300 to-teal-300 bg-clip-text text-transparent">
              Mobile Browser
            </span>
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
            Pick a time pack, scan the eSewa / Fonepay QR, and play fullscreen in
            Chrome or Safari the moment your payment is approved.
          </p>

          <div className="mt-5 flex justify-center">
            <StatusBadge
              status={pcStatus}
              remainingSeconds={remainingSeconds}
            />
          </div>
          {statusError && (
            <p className="mt-2 text-xs text-amber-400">{statusError}</p>
          )}
        </section>

        {/* How it works strip */}
        <section className="mb-8 grid grid-cols-3 gap-2 sm:gap-4">
          {[
            { icon: QrCode, label: "1. Pay via QR", sub: "eSewa / Fonepay" },
            { icon: ShieldCheck, label: "2. Quick Approve", sub: "Usually < 1 min" },
            { icon: Smartphone, label: "3. Play Live", sub: "Browser fullscreen" },
          ].map((step) => (
            <div
              key={step.label}
              className="flex flex-col items-center rounded-2xl border border-white/10 bg-slate-900/50 px-2 py-3 text-center backdrop-blur sm:flex-row sm:gap-3 sm:px-4 sm:py-3.5 sm:text-left"
            >
              <div className="mb-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-400 sm:mb-0 sm:h-10 sm:w-10">
                <step.icon className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-white sm:text-sm">
                  {step.label}
                </p>
                <p className="text-[10px] text-slate-400 sm:text-xs">{step.sub}</p>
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
            <div className="rounded-3xl border border-white/10 bg-[#0f121b]/90 p-5 shadow-xl shadow-black/40 backdrop-blur sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-white">
                  1. Choose Time Pack
                </h2>
                <span className="text-xs font-medium text-emerald-400">
                  Prices in NPR
                </span>
              </div>

              {packages.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-white/5 p-6 text-center text-sm text-slate-400">
                  {loadingStatus
                    ? "Loading packages..."
                    : "No active packages available right now."}
                </div>
              ) : (
                <div className="space-y-3">
                  {packages.map((pkg, idx) => {
                    const isSelected = pkg.id === selectedPackage?.id;
                    const isPopular = idx === 1 || pkg.duration_minutes === 60;
                    const perMin = (pkg.price_npr / pkg.duration_minutes).toFixed(1);

                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => setSelectedPackageId(pkg.id)}
                        className={`group relative flex w-full items-center justify-between rounded-2xl border p-4 text-left transition-all active:scale-[0.99] ${
                          isSelected
                            ? "border-emerald-400 bg-emerald-500/12 shadow-[0_0_24px_rgba(16,185,129,0.16)]"
                            : "border-white/10 bg-slate-900/60 hover:border-white/25 hover:bg-slate-800/60"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                              isSelected
                                ? "border-emerald-400 bg-emerald-400 text-slate-950"
                                : "border-slate-600 bg-transparent"
                            }`}
                          >
                            {isSelected && <CheckCircle2 className="h-3.5 w-3.5" />}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-display text-base font-bold text-white">
                                {pkg.name}
                              </span>
                              {isPopular && (
                                <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cyan-300">
                                  Popular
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
            <div className="rounded-3xl border border-white/10 bg-[#0f121b]/90 p-5 shadow-xl shadow-black/40 backdrop-blur sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-white">
                  2. Scan & Pay
                </h2>
                <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  eSewa / Fonepay
                </span>
              </div>

              <div className="flex flex-col items-center rounded-2xl border border-white/10 bg-slate-950/70 p-4 text-center">
                {qrImageUrl ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setQrModalOpen(true)}
                      className="group relative overflow-hidden rounded-2xl border-4 border-white bg-white p-2 shadow-lg transition hover:scale-[1.02]"
                      aria-label="Enlarge payment QR code"
                    >
                      <img
                        src={qrImageUrl}
                        alt="eSewa / Fonepay Payment QR Code"
                        className="h-52 w-52 object-contain sm:h-56 sm:w-56"
                      />
                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-slate-900/90 px-2.5 py-1 text-[10px] font-medium text-white shadow">
                        <Maximize2 className="h-3 w-3" />
                        Zoom
                      </span>
                    </button>
                    <p className="mt-3 text-xs text-slate-400">
                      Tap QR to enlarge or screenshot it to scan inside eSewa /
                      Khalti / Banking app.
                    </p>
                  </>
                ) : (
                  <div className="flex h-48 w-full flex-col items-center justify-center rounded-xl border border-dashed border-amber-500/30 bg-amber-500/5 px-4 text-center">
                    <QrCode className="mb-2 h-10 w-10 text-amber-400/80" />
                    <p className="text-sm font-medium text-amber-200">
                      Payment QR Not Set Yet
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Admin: set <code className="text-amber-300">qr_image_url</code>{" "}
                      inside <code className="text-amber-300">/admin</code> settings.
                    </p>
                  </div>
                )}

                {selectedPackage && (
                  <div className="mt-4 flex w-full items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5">
                    <span className="text-xs font-medium text-emerald-200">
                      Amount to Pay ({selectedPackage.name})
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
            <div className="rounded-3xl border border-white/10 bg-[#0f121b]/90 p-5 shadow-xl shadow-black/40 backdrop-blur sm:p-6">
              <div className="mb-5">
                <h2 className="font-display text-lg font-semibold text-white">
                  3. Confirm Your Payment
                </h2>
                <p className="mt-1 text-xs text-slate-400 sm:text-sm">
                  Enter your details and payment reference so we can approve and
                  start your timer right away.
                </p>
              </div>

              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="player_name"
                      className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-300"
                    >
                      Player Name *
                    </label>
                    <input
                      id="player_name"
                      name="player_name"
                      type="text"
                      required
                      maxLength={80}
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="e.g. Aarav Shrestha"
                      className="h-12 w-full rounded-xl border border-white/15 bg-slate-950/80 px-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="player_phone"
                      className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-300"
                    >
                      Phone Number *
                    </label>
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
                      className="h-12 w-full rounded-xl border border-white/15 bg-slate-950/80 px-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="transaction_id"
                    className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-300"
                  >
                    Transaction ID / Reference Code *
                  </label>
                  <input
                    id="transaction_id"
                    name="transaction_id"
                    type="text"
                    required
                    maxLength={100}
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    placeholder="e.g. 0009X8Y7Z or Fonepay PRN"
                    className="h-12 w-full rounded-xl border border-white/15 bg-slate-950/80 px-4 font-mono text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                  />
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    Found in your eSewa / Fonepay receipt under Reference Code or
                    Transaction ID.
                  </p>
                </div>

                {/* Screenshot Upload */}
                <div>
                  <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-300">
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
                    <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3">
                      <img
                        src={screenshotPreview}
                        alt="Payment proof preview"
                        className="h-20 w-20 rounded-xl border border-white/10 object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-white">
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
                          className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200"
                        >
                          <Upload className="h-3 w-3" />
                          Change image
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={clearScreenshot}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-slate-900 text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300"
                        aria-label="Remove screenshot"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 bg-slate-950/60 px-4 py-7 text-center transition hover:border-emerald-400/50 hover:bg-emerald-500/5 active:scale-[0.99]"
                    >
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/5 text-emerald-400">
                        <ImagePlus className="h-5 w-5" />
                      </div>
                      <span className="text-sm font-medium text-slate-200">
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
                  <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      The PC is currently in use. You can still submit your
                      booking now — admin will approve your timer as soon as the
                      current session ends.
                    </span>
                  </div>
                )}

                {pcStatus === "offline" && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/25 bg-rose-500/10 p-3.5 text-xs leading-relaxed text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>
                      The gaming PC appears offline right now. Your booking can
                      still be queued for when it comes online.
                    </span>
                  </div>
                )}

                {submitError && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-500/15 p-3.5 text-sm text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{submitError}</span>
                  </div>
                )}

                {/* Order Summary & Submit */}
                <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-4">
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
                  <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-2.5">
                    <span className="text-sm font-medium text-slate-300">
                      Total Paid
                    </span>
                    <span className="font-display text-2xl font-bold tabular-nums text-emerald-400">
                      {selectedPackage ? formatNpr(selectedPackage.price_npr) : "Rs 0"}
                    </span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !selectedPackage}
                  className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-400 to-cyan-400 font-display text-base font-bold text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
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
                  After submitting, stay on the waiting screen. Your game launches
                  automatically once approved.
                </p>
              </div>
            </div>
          </div>
        </form>
      </main>

      <footer className="border-t border-white/10 bg-[#07080d]/80 py-5">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:px-6">
          <span>CloudRig.np — Instant Mobile-Browser PC Gaming</span>
          <Link
            href="/admin"
            className="text-slate-500 transition hover:text-slate-300"
          >
            Admin Portal
          </Link>
        </div>
      </footer>

      {/* Enlarged QR Modal */}
      {qrModalOpen && qrImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setQrModalOpen(false)}
        >
          <div
            className="relative w-full max-w-sm rounded-3xl border border-white/15 bg-slate-900 p-5 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setQrModalOpen(false)}
              className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-slate-200 transition hover:bg-white/20"
              aria-label="Close QR modal"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-display text-lg font-bold text-white">
              Scan to Pay {selectedPackage ? formatNpr(selectedPackage.price_npr) : ""}
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              eSewa / Fonepay / Mobile Banking
            </p>
            <div className="mx-auto mt-4 inline-block rounded-2xl bg-white p-3">
              <img
                src={qrImageUrl}
                alt="Payment QR Code Full Size"
                className="h-64 w-64 object-contain sm:h-72 sm:w-72"
              />
            </div>
            <p className="mt-3 text-xs text-slate-400">
              Take a screenshot to scan from your payment app if you are on the
              same phone.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
