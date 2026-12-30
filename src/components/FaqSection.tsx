"use client";

import { useState } from "react";
import { ChevronDown, HelpCircle } from "lucide-react";

const FAQS = [
  {
    q: "How does CloudRig work?",
    a: "Choose a gaming time pack, pay via eSewa or Fonepay QR, and submit your transaction reference. Once approved, our live gaming PC streams directly into your browser window with real-time audio and controls.",
  },
  {
    q: "Do I need a gaming PC?",
    a: "No! The game runs on our dedicated gaming PC in Nepal. Your phone, tablet, or laptop only decodes the live video stream — so even budget devices work smoothly.",
  },
  {
    q: "Can I play on Android?",
    a: "Yes. Open CloudRig.np in Chrome on Android (or Safari on iPhone/iPad), rotate your phone sideways into landscape mode, and tap Fullscreen for the best experience.",
  },
  {
    q: "Do I need to install an application?",
    a: "No app installation is required! Everything runs directly in your mobile or desktop browser — no Moonlight, Tailscale, or large game downloads needed.",
  },
  {
    q: "How do I pay using eSewa?",
    a: "Select your package, scan the displayed eSewa / Fonepay QR code (tap it to enlarge or screenshot it to scan inside your wallet app), complete payment, and paste the Transaction ID / Reference Code into the checkout form.",
  },
  {
    q: "How long does payment approval take?",
    a: "When the gaming PC is online and available, approvals typically take under 1 to 2 minutes. Stay on your waiting screen and your game opens automatically as soon as it is approved.",
  },
  {
    q: "What happens if the gaming PC is offline?",
    a: "You can check the live PC status badge at the top of the page anytime. If the rig shows Offline, wait until it turns Available Now or reach out before sending payment. You can also pre-book a future time slot from the Book Time page.",
  },
  {
    q: "What internet speed do I need?",
    a: "For smooth gameplay, we recommend at least 15–25 Mbps stable Wi-Fi (5 GHz preferred) or strong 4G/5G with low ping. Use the built-in Connection Test on the homepage before booking to check your latency.",
  },
];

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" className="scroll-mt-24 py-16 sm:py-24">
      <div className="mx-auto max-w-4xl">
        <div className="mb-10 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-purple-500/30 bg-purple-500/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-widest text-purple-300">
            <HelpCircle className="h-3.5 w-3.5" />
            FAQ
          </span>
          <h2 className="mt-4 font-display text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
            Frequently Asked <span className="brand-gradient-text">Questions</span>
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm text-slate-400 sm:text-base">
            Everything you need to know before starting your first cloud gaming session.
          </p>
        </div>

        <div className="space-y-3">
          {FAQS.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div
                key={item.q}
                className={`overflow-hidden rounded-2xl border transition-colors ${
                  isOpen
                    ? "border-purple-500/45 bg-[#11131a]"
                    : "border-white/10 bg-[#11131a]/65 hover:border-white/20"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left sm:px-6 sm:py-5"
                >
                  <span className="font-display text-sm font-bold text-white sm:text-base">
                    {item.q}
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-purple-300 transition-transform duration-300 ${
                      isOpen ? "rotate-180 text-sky-300" : ""
                    }`}
                  />
                </button>
                <div
                  className={`grid transition-all duration-300 ease-out ${
                    isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="overflow-hidden">
                    <p className="px-5 pb-5 text-sm leading-relaxed text-slate-300 sm:px-6">
                      {item.a}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
