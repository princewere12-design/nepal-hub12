"use client";

import { useLayoutEffect, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger);

const EXPO_OUT = "expo.out";

/**
 * Exact motion choreography extracted from https://marksverse.com/
 * (GSAP + ScrollTrigger + Lenis, identical durations, delays, staggers,
 * eases, velocity-reactive marquee, pinned 4-step walkthrough, clip-path
 * CTA band scrub, char/line mask reveals, and magnetic fine-pointer buttons).
 */
export function useMarksverseMotion(rootRef: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const mm = gsap.matchMedia();
    const q = gsap.utils.selector(root);

    mm.add(
      {
        motion: "(prefers-reduced-motion: no-preference)",
        desktop: "(min-width: 1024px)",
        fine: "(pointer: fine)",
      },
      (context) => {
        const { motion, desktop, fine } = context.conditions ?? {};
        if (!motion) return;

        root.dataset.motion = "on";

        // 1. Exact Lenis smooth scrolling synced to GSAP ticker
        const lenis = new Lenis({
          lerp: 0.12,
          anchors: { offset: -72 },
        });
        lenis.on("scroll", ScrollTrigger.update);
        const tick = (time: number) => lenis.raf(time * 1000);
        gsap.ticker.add(tick);
        gsap.ticker.lagSmoothing(0);

        // Skip loader lock if user navigated straight to a #hash anchor
        const hasHash =
          typeof window !== "undefined" && window.location.hash.length > 1;
        const loader = q("[data-loader]")[0] as HTMLElement | undefined;
        const loaderCount = q("[data-loader-count]")[0] as
          | HTMLElement
          | undefined;
        const showLoader = Boolean(loader && loaderCount && !hasHash);

        if (showLoader) lenis.stop();

        // 2. Scroll progress bar (scaleX 0 -> 1, scrub 0.3)
        const progressEl = q("[data-scroll-progress]")[0];
        if (progressEl) {
          gsap.to(progressEl, {
            scaleX: 1,
            ease: "none",
            scrollTrigger: { start: 0, end: "max", scrub: 0.3 },
          });
        }

        // 3. Initial loader + Hero entrance timeline (verbatim offsets)
        const heroTitleLines = q("[data-hero-title] .split-line");
        const heroFade = q("[data-hero-fade]");
        const railCells = q(".rail-cell");
        const railMeta = q("[data-rail-meta]");
        const counter = { value: 0 };

        const tl = gsap.timeline({ defaults: { ease: EXPO_OUT } });

        if (showLoader && loader && loaderCount) {
          gsap.set(loader, { display: "flex" });
          tl.to(counter, {
            value: Number(loaderCount.dataset.countTo) || 60,
            duration: 0.9,
            ease: "power2.inOut",
            onUpdate: () => {
              loaderCount.textContent = String(
                Math.round(counter.value)
              ).padStart(2, "0");
            },
          })
            .to(loader, {
              yPercent: -100,
              duration: 0.8,
              ease: "expo.inOut",
            })
            .set(loader, { display: "none" });
        }

        tl.call(
          () => {
            if (showLoader) lenis.start();
            requestAnimationFrame(() => ScrollTrigger.refresh());
          },
          [],
          showLoader ? 1.2 : 0
        );

        if (heroTitleLines.length) {
          tl.from(
            heroTitleLines,
            { yPercent: 110, duration: 1.1, stagger: 0.09 },
            showLoader ? "-=0.45" : 0
          );
        }
        if (heroFade.length) {
          tl.from(
            heroFade,
            { y: 24, autoAlpha: 0, duration: 0.9, stagger: 0.08 },
            "-=0.8"
          );
        }
        if (railCells.length) {
          tl.from(
            railCells,
            {
              scaleY: 0.08,
              autoAlpha: 0,
              transformOrigin: "bottom",
              duration: 0.9,
              stagger: { each: 0.012, from: "start" },
            },
            "-=0.9"
          );
        }
        if (railMeta.length) {
          tl.from(railMeta, { autoAlpha: 0, duration: 0.6 }, "-=0.5");
        }

        // 4. Hero 24-hour rail scroll parallax
        const topEl = q("#top")[0];
        if (railCells.length && topEl) {
          gsap.to(railCells, {
            yPercent: (i: number) => -18 - (i % 6) * 9,
            ease: "none",
            scrollTrigger: {
              trigger: topEl,
              start: "bottom 85%",
              end: "bottom top",
              scrub: 0.6,
            },
          });
        }

        // 5. Velocity-reactive marquee (`Pick · Pay · Play`)
        const bandTrack = q("[data-band-track]")[0];
        if (bandTrack) {
          const marqueeTween = gsap.to(bandTrack, {
            xPercent: -50,
            duration: 26,
            ease: "none",
            repeat: -1,
          });
          ScrollTrigger.create({
            trigger: bandTrack,
            start: "top bottom",
            end: "bottom top",
            onUpdate: (self) => {
              const v = self.getVelocity();
              gsap.to(marqueeTween, {
                timeScale: gsap.utils.clamp(-5, 5, v / 220) || 1,
                duration: 0.3,
                overwrite: true,
              });
              gsap.to(bandTrack, {
                skewX: gsap.utils.clamp(-9, 9, -(v / 260)),
                duration: 0.4,
                overwrite: "auto",
              });
            },
          });
        }

        // 6. Line-masked section headline reveals (`[data-reveal]`)
        q("[data-reveal]").forEach((el) => {
          const lines = el.querySelectorAll(".split-line");
          if (lines.length) {
            gsap.from(lines, {
              yPercent: 110,
              duration: 1.0,
              ease: EXPO_OUT,
              stagger: 0.08,
              scrollTrigger: { trigger: el, start: "top 86%", once: true },
            });
          } else {
            gsap.from(el, {
              y: 28,
              autoAlpha: 0,
              duration: 1.0,
              ease: EXPO_OUT,
              scrollTrigger: { trigger: el, start: "top 86%", once: true },
            });
          }
        });

        // 7. Desktop pinned 4-step walkthrough (`#how`, >= 1024px)
        const walkWrap = q("[data-walk]")[0];
        const howSection = q("#how")[0];
        if (walkWrap && howSection && desktop) {
          root.dataset.walk = "pinned";
          const steps = q("[data-walk-step]") as HTMLElement[];
          const screens = q("[data-walk-screen]") as HTMLElement[];
          const fill = q("[data-walk-fill]")[0];
          const countEl = q("[data-walk-count]")[0];
          const clocks = q("[data-walk-clock]") as HTMLElement[];
          const clockFill = q("[data-walk-clock-fill]");
          const total = steps.length;
          let activeIdx = -1;

          const updateWalk = (progress: number) => {
            const raw = progress * total;
            const idx = Math.min(total - 1, Math.floor(raw));
            if (idx !== activeIdx) {
              activeIdx = idx;
              const stateFor = (i: number) =>
                i === idx ? "active" : i < idx ? "done" : "ahead";
              steps.forEach((s, i) => {
                s.dataset.state = stateFor(i);
              });
              screens.forEach((sc, i) => {
                sc.dataset.state = stateFor(i);
              });
              if (countEl) countEl.textContent = String(idx + 1);
            }
            if (fill) gsap.set(fill, { scaleY: progress });
            const clockProgress = gsap.utils.clamp(0, 1, raw - (total - 1));
            clocks.forEach((el) => {
              const totalSec = Math.round(
                60 * (Number(el.dataset.minutes) || 60) * (1 - clockProgress)
              );
              const mm = String(Math.floor(totalSec / 60)).padStart(2, "0");
              const ss = String(totalSec % 60).padStart(2, "0");
              el.textContent = `${mm}:${ss}`;
            });
            if (clockFill.length) {
              gsap.set(clockFill, { scaleX: clockProgress });
            }
          };

          updateWalk(0);
          ScrollTrigger.create({
            trigger: howSection,
            start: "top top",
            end: () => `+=${2 * window.innerHeight}`,
            pin: true,
            scrub: true,
            anticipatePin: 1,
            invalidateOnRefresh: true,
            onUpdate: (self) => updateWalk(self.progress),
          });
        }

        // 8. Staggered row/card reveals (`[data-rows]`)
        q("[data-rows]").forEach((container) => {
          const children = Array.from(container.children);
          if (!children.length) return;
          gsap.from(children, {
            y: 28,
            autoAlpha: 0,
            duration: 0.8,
            ease: EXPO_OUT,
            stagger: 0.07,
            clearProps: "transform,opacity,visibility",
            scrollTrigger: {
              trigger: container,
              start: "top 90%",
              once: true,
              invalidateOnRefresh: true,
            },
          });
        });

        // 9. Giant price char-mask reveal (`[data-price]`)
        const priceEl = q("[data-price]")[0];
        if (priceEl) {
          const chars = priceEl.querySelectorAll(".split-char");
          if (chars.length) {
            gsap.from(chars, {
              yPercent: 115,
              duration: 1.1,
              ease: EXPO_OUT,
              stagger: 0.06,
              scrollTrigger: { trigger: priceEl, start: "top 85%", once: true },
            });
          }
        }

        // 10. Full-bleed CTA band clip-path reveal (`#download`)
        const downloadEl = q("#download")[0];
        if (downloadEl) {
          gsap.from(downloadEl, {
            clipPath: "inset(18% 6% 18% 6% round 28px)",
            ease: "none",
            scrollTrigger: {
              trigger: downloadEl,
              start: "top 95%",
              end: "top 45%",
              scrub: 0.5,
            },
          });
        }

        // 11. Giant footer wordmark char reveal (`[data-wordmark]`)
        const wordmarkEl = q("[data-wordmark]")[0];
        if (wordmarkEl) {
          const chars = wordmarkEl.querySelectorAll(".split-char");
          if (chars.length) {
            gsap.from(chars, {
              yPercent: 55,
              autoAlpha: 0,
              duration: 1.0,
              ease: EXPO_OUT,
              stagger: 0.05,
              scrollTrigger: {
                trigger: wordmarkEl,
                start: "top 96%",
                once: true,
              },
            });
          }
        }

        // 12. Magnetic hover pull on fine-pointer desktops (`[data-magnetic]`)
        const magneticCleanups: Array<() => void> = [];
        if (fine) {
          q("[data-magnetic]").forEach((btn) => {
            const xTo = gsap.quickTo(btn, "x", {
              duration: 0.5,
              ease: "power3.out",
            });
            const yTo = gsap.quickTo(btn, "y", {
              duration: 0.5,
              ease: "power3.out",
            });
            const onMove = (e: Event) => {
              const pe = e as PointerEvent;
              const rect = btn.getBoundingClientRect();
              xTo((pe.clientX - (rect.left + rect.width / 2)) * 0.28);
              yTo((pe.clientY - (rect.top + rect.height / 2)) * 0.28);
            };
            const onLeave = () => {
              xTo(0);
              yTo(0);
            };
            btn.addEventListener("pointermove", onMove);
            btn.addEventListener("pointerleave", onLeave);
            magneticCleanups.push(() => {
              btn.removeEventListener("pointermove", onMove);
              btn.removeEventListener("pointerleave", onLeave);
            });
          });
        }

        document.fonts?.ready.then(() => ScrollTrigger.refresh());

        // Recalculate ScrollTrigger positions whenever async content (e.g.
        // LiveGamingActivity, ConnectionTestCard, FAQ accordions) resizes page
        let refreshTimer: number | undefined;
        const ro = new ResizeObserver(() => {
          window.clearTimeout(refreshTimer);
          refreshTimer = window.setTimeout(() => ScrollTrigger.refresh(), 120);
        });
        ro.observe(root);

        return () => {
          window.clearTimeout(refreshTimer);
          ro.disconnect();
          magneticCleanups.forEach((fn) => fn());
          delete root.dataset.motion;
          delete root.dataset.walk;
          gsap.ticker.remove(tick);
          lenis.destroy();
          if (loader) gsap.set(loader, { clearProps: "all" });
        };
      }
    );

    return () => mm.revert();
  }, [rootRef]);
}
