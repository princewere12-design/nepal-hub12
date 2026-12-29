"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Gamepad2, LayoutDashboard, LogIn, User } from "lucide-react";
import type { SafeUser } from "@/lib/types";

interface SiteNavProps {
  active?: "home" | "book" | "dashboard" | "login";
  rightSlot?: React.ReactNode;
}

export function SiteNav({ active, rightSlot }: SiteNavProps) {
  const [user, setUser] = useState<SafeUser | null>(null);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { user?: SafeUser | null }) => setUser(d.user ?? null))
      .catch(() => {});
  }, []);

  const linkClass = (isActive: boolean) =>
    `inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
      isActive
        ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
        : "text-slate-300 hover:bg-white/5 hover:text-white"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#07080d]/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/20">
            <Gamepad2 className="h-5 w-5" />
          </div>
          <div>
            <p className="font-display text-base font-bold leading-none tracking-tight text-white">
              CloudRig<span className="text-emerald-400">.np</span>
            </p>
            <p className="mt-0.5 hidden text-[10px] font-medium uppercase tracking-widest text-slate-400 sm:block">
              Cloud Gaming Platform
            </p>
          </div>
        </Link>

        <nav className="flex items-center gap-1 sm:gap-1.5">
          <Link href="/" className={linkClass(active === "home")}>
            <Gamepad2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Play Now</span>
          </Link>
          <Link href="/book" className={linkClass(active === "book")}>
            <CalendarDays className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Book Time</span>
          </Link>
          {user ? (
            <Link href="/dashboard" className={linkClass(active === "dashboard")}>
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.display_name}
                  className="h-4 w-4 rounded-full object-cover"
                />
              ) : (
                <LayoutDashboard className="h-3.5 w-3.5" />
              )}
              <span className="max-w-[90px] truncate">{user.display_name}</span>
            </Link>
          ) : (
            <Link href="/login" className={linkClass(active === "login")}>
              {active === "login" ? (
                <User className="h-3.5 w-3.5" />
              ) : (
                <LogIn className="h-3.5 w-3.5" />
              )}
              <span>Sign In</span>
            </Link>
          )}
          {rightSlot && <div className="ml-1 hidden md:block">{rightSlot}</div>}
        </nav>
      </div>
    </header>
  );
}
