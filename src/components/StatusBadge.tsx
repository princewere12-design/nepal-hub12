"use client";

import { formatCountdownMMSS } from "@/lib/format";
import type { PcStatus } from "@/lib/types";

interface StatusBadgeProps {
  status: PcStatus;
  remainingSeconds: number;
  compact?: boolean;
}

export function StatusBadge({
  status,
  remainingSeconds,
  compact = false,
}: StatusBadgeProps) {
  if (status === "available") {
    return (
      <span
        className={`inline-flex items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-500/12 font-semibold text-emerald-200 shadow-[0_0_24px_-6px_rgba(16,185,129,0.5)] backdrop-blur-md ${
          compact ? "px-2.5 py-1 text-[11px]" : "px-4 py-1.5 text-sm"
        }`}
      >
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
        </span>
        <span>Available Now</span>
      </span>
    );
  }

  if (status === "in_use") {
    const countdownText = formatCountdownMMSS(remainingSeconds);
    return (
      <span
        className={`inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-amber-500/12 font-semibold text-amber-200 shadow-[0_0_24px_-6px_rgba(245,158,11,0.45)] backdrop-blur-md ${
          compact ? "px-2.5 py-1 text-[11px]" : "px-4 py-1.5 text-sm"
        }`}
      >
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-400" />
        </span>
        <span className="tabular-nums">
          In Use — free in <strong className="font-mono">{countdownText}</strong>
        </span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border border-rose-400/30 bg-rose-500/10 font-semibold text-rose-200 backdrop-blur-md ${
        compact ? "px-2.5 py-1 text-[11px]" : "px-4 py-1.5 text-sm"
      }`}
    >
      <span className="h-2 w-2 rounded-full bg-rose-400" />
      <span>PC Offline</span>
    </span>
  );
}
