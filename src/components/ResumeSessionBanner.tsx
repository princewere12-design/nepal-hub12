"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Gamepad2, Loader2, Timer } from "lucide-react";
import { formatCountdownMMSS } from "@/lib/format";

interface ResumeSessionInfo {
  kind: "quick" | "dashboard";
  status: "pending" | "active";
  href: string;
  title: string;
  remaining_seconds: number;
}

export function ResumeSessionBanner() {
  const [info, setInfo] = useState<ResumeSessionInfo | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch("/api/sessions/current", { cache: "no-store" });
        if (!res.ok) return;
        const d = (await res.json()) as { session: ResumeSessionInfo | null };
        setInfo(d.session);
      } catch {
        // ignore transient network glitches
      }
    };
    void load();
    const poll = window.setInterval(() => void load(), 6000);
    return () => window.clearInterval(poll);
  }, []);

  useEffect(() => {
    if (!info || info.status !== "active" || info.remaining_seconds <= 0) return;
    const tick = window.setInterval(() => {
      setInfo((curr) =>
        curr && curr.remaining_seconds > 0
          ? { ...curr, remaining_seconds: curr.remaining_seconds - 1 }
          : curr
      );
    }, 1000);
    return () => window.clearInterval(tick);
  }, [info?.status, info?.href]);

  if (!info) return null;

  const isActive = info.status === "active";

  return (
    <div className="fixed inset-x-0 bottom-[4.75rem] z-40 mx-auto max-w-2xl px-3 sm:bottom-4 sm:px-4">
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur-xl ${
          isActive
            ? "border-emerald-400/60 bg-[#0b1916]/95 text-emerald-100 shadow-emerald-500/20"
            : "border-amber-400/55 bg-[#1b1408]/95 text-amber-100 shadow-amber-500/15"
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl ${
              isActive
                ? "bg-emerald-400/20 text-emerald-300"
                : "bg-amber-400/20 text-amber-300"
            }`}
          >
            {isActive ? (
              <Gamepad2 className="h-5 w-5" />
            ) : (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
          </div>
          <div>
            <p className="font-display text-sm font-bold text-white">
              {isActive
                ? "Your Gaming Session Is Still Live!"
                : "Booking Waiting for Admin Approval"}
            </p>
            <p className="flex items-center gap-1.5 text-xs opacity-90">
              <span>{info.title}</span>
              {isActive && (
                <>
                  <span>•</span>
                  <Timer className="h-3.5 w-3.5" />
                  <span className="font-mono font-bold">
                    {formatCountdownMMSS(info.remaining_seconds)} left
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <Link
          href={info.href}
          className={`inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-extrabold uppercase tracking-wider transition hover:brightness-110 ${
            isActive
              ? "bg-emerald-400 text-slate-950"
              : "bg-amber-400 text-slate-950"
          }`}
        >
          {isActive ? "Resume Game" : "Open Waiting Room"}
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
