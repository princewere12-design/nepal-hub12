"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

const FAQS = [
  {
    q: "How does CloudRig work?",
    a: "Choose a gaming time pack, pay via eSewa or Fonepay QR, and submit your transaction reference. Once approved, our live PS5 console streams directly into your browser window with real-time audio and controls.",
  },
  {
    q: "Do I need to own a PS5?",
    a: "No. The game runs on our dedicated PS5 console in Nepal. Your phone, tablet, or laptop only plays the live video stream, so budget devices work smoothly.",
  },
  {
    q: "Can I play on Android?",
    a: "Yes. Open CloudRig Nepal in Chrome on Android (or Safari on iPhone/iPad), rotate your phone sideways into landscape mode, and tap Fullscreen for the best experience.",
  },
  {
    q: "Do I need to install an application?",
    a: "No app installation is required. Everything runs directly inside your browser — no Moonlight, Tailscale, or large game downloads needed.",
  },
  {
    q: "How do I pay using eSewa?",
    a: "Select your package, scan the displayed eSewa / Fonepay QR code (tap it to enlarge or screenshot it to scan inside your wallet app), complete payment, and enter the Transaction ID / Reference Code in the checkout form.",
  },
  {
    q: "How long does payment approval take?",
    a: "When the PS5 console is online and available, approvals typically take 1 to 2 minutes. Keep your waiting screen open and the game launches automatically once approved.",
  },
  {
    q: "What happens if the PS5 console is offline?",
    a: "Check the live console status badge at the top of the site before paying. If it shows Offline, wait until it turns Available Now or reserve a future time slot from Book Time.",
  },
  {
    q: "What internet speed do I need?",
    a: "We recommend at least 15–25 Mbps stable Wi-Fi (5 GHz preferred) or strong 4G/5G with low ping. Run the built-in Connection Test on this page before booking.",
  },
];

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" className="scroll-mt-24 py-16 sm:py-20">
      <div className="mx-auto max-w-4xl">
        <div className="mb-10 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#00b8d4]">
            Frequently Asked Questions
          </p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Common Questions
          </h2>
          <p className="mx-auto mt-2.5 max-w-xl text-sm text-slate-400">
            Clear answers before you book your first gaming session.
          </p>
        </div>

        <div className="divide-y divide-[#1e2a38] overflow-hidden rounded-2xl border border-[#1e2a38] bg-[#121a24]">
          {FAQS.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-[#16202c] sm:px-6 sm:py-5"
                >
                  <span className="font-display text-sm font-semibold text-white sm:text-base">
                    {item.q}
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-slate-400 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-[#00b8d4]" : ""
                    }`}
                  />
                </button>
                <div
                  className={`grid transition-all duration-200 ease-out ${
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
