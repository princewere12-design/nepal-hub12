"use client";

import { Plus } from "lucide-react";
import { MaskedLines } from "./SplitTextHelpers";

const FAQS = [
  {
    q: "How does CloudRig Nepal work?",
    a: "Choose a gaming time pack, pay via Khalti, eSewa, or Fonepay QR, and submit your transaction reference. Once verified, our live PS5 console streams straight into your browser window with audio and controls.",
  },
  {
    q: "Do I need to own a PS5 or gaming PC?",
    a: "No. The game runs on our dedicated PS5 console in Nepal. Your phone, tablet, or laptop only decodes the live stream, so everyday devices run smoothly.",
  },
  {
    q: "Can I play on Android or iPhone?",
    a: "Yes. Open CloudRig Nepal in Chrome on Android or Safari on iPhone/iPad, rotate your phone sideways into landscape mode, and tap Fullscreen.",
  },
  {
    q: "Do I need to install an application?",
    a: "No app installation is required. Everything runs directly in your browser — no Moonlight, Tailscale, or game downloads on your device.",
  },
  {
    q: "How do I pay using Khalti, eSewa, or Fonepay?",
    a: "Pick your package, scan the QR code in the checkout section (tap it to enlarge or screenshot it to scan in your wallet app), complete payment, and paste the Transaction ID / Reference Code.",
  },
  {
    q: "How long does payment approval take?",
    a: "When the console is online and available, approvals typically take 1 to 2 minutes. Keep your waiting screen open and the game launches automatically once confirmed.",
  },
  {
    q: "What happens if the console is offline or busy?",
    a: "Check the live status badge and 24-hour strip before paying. If the console is busy or offline, wait until it turns Available Now or reserve a future slot from Book Time.",
  },
  {
    q: "What internet speed do I need?",
    a: "We recommend 15–25 Mbps stable Wi-Fi (5 GHz preferred) or strong 4G/5G with low ping. Run the built-in Connection Test on this page before booking.",
  },
];

export function FaqSection() {
  return (
    <section
      id="questions"
      className="scroll-mt-24 border-t border-[#333333] bg-[#171717] py-20 sm:py-28"
    >
      <div className="wrap grid gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-20">
        <div>
          <div className="lg:sticky lg:top-28">
            <h2
              data-reveal
              className="font-display text-[clamp(2rem,4.6vw,3.5rem)] font-medium leading-[1.05] tracking-[-0.03em] text-white"
            >
              <MaskedLines lines={["Straight answers."]} />
            </h2>
            <p className="mt-4 max-w-[26em] text-[17px] leading-[1.5] text-[#d1d1d1]">
              Everything you need to know about payments, latency, devices, and
              how sessions work.
            </p>
          </div>
        </div>

        <div data-rows>
          {FAQS.map((item, idx) => (
            <details
              key={item.q}
              open={idx === 0}
              className="faq-item border-t border-[#333333] last:border-b"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[18px] font-medium leading-[26px] text-white transition hover:text-[#8ee8f5] sm:text-[20px] sm:leading-[28px]">
                <span>{item.q}</span>
                <Plus className="plus h-5 w-5 shrink-0 text-[#8ee8f5]" />
              </summary>
              <p className="max-w-[58ch] pb-6 text-[15px] leading-[1.6] text-[#d1d1d1]">
                {item.a}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
