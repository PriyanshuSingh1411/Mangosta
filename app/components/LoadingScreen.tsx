 "use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import gsap from "gsap";
import Image from "next/image";
import { useSiteStore } from "@/app/store/useSiteStore";
import { useIsDarkMode } from "@/app/lib/useTheme";
import { noBrowserSubscription } from "@/app/lib/useBrowserValue";

// The intro plays once per visit (until the tab is closed).
const INTRO_KEY = "mangosta-intro-played";
let introPlayed = false;

function hasIntroPlayed(): boolean {
  try {
    return introPlayed || window.sessionStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return introPlayed;
  }
}

function rememberIntroPlayed(): void {
  introPlayed = true;
  try {
    window.sessionStorage.setItem(INTRO_KEY, "1");
  } catch {
    // Storage blocked: remembered until the page is reloaded.
  }
}

export default function LoadingScreen() {
  const containerRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const counterRef = useRef<HTMLSpanElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const [isDone, setIsDone] = useState(false);
  const darkMode = useIsDarkMode();
  const setLoaded = useSiteStore((s) => s.setLoaded);
  const prefersReducedMotion = useSiteStore((s) => s.prefersReducedMotion);
  const alreadyPlayed = useSyncExternalStore(noBrowserSubscription, hasIntroPlayed, () => false);

  useEffect(() => {
    if (alreadyPlayed) {
      setLoaded();
      return;
    }

    const counterObj = { value: 0 };
    const tl = gsap.timeline({
      defaults: { ease: "power2.inOut" },
      onComplete: () => {
        rememberIntroPlayed();
        setLoaded();
        setIsDone(true);
      },
    });

    if (prefersReducedMotion) {
      // Fast, minimal path: skip the theatrical count-up entirely.
      if (counterRef.current) counterRef.current.textContent = "100";
      tl.to(containerRef.current, { opacity: 0, duration: 0.2, delay: 0.1 });
      return () => {
        tl.kill();
      };
    }

    tl.set(logoRef.current, { opacity: 0, y: 14 })
      .to(logoRef.current, { opacity: 1, y: 0, duration: 0.3, ease: "power3.out" })
      .to(
        counterObj,
        {
          value: 100,
          duration: 0.5,
          ease: "power1.inOut",
          onUpdate: () => {
            if (counterRef.current) {
              counterRef.current.textContent = String(Math.floor(counterObj.value)).padStart(2, "0");
            }
          },
        },
        "-=0.2"
      )
      .to(lineRef.current, { scaleX: 1, duration: 0.5, ease: "power1.inOut" }, "<")
      .to(containerRef.current, { yPercent: -100, duration: 0.45, ease: "power4.inOut" });

    return () => {
      tl.kill();
    };
  }, [setLoaded, prefersReducedMotion, alreadyPlayed]);

  if (isDone || alreadyPlayed) return null;

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[9997] flex flex-col items-center justify-center bg-void"
      role="status"
      aria-live="polite"
      aria-label="Loading Mangosta"
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3LnczLm9yZy8yMDAwL3N2ZyIgd2lkdGg9JzIwMCcgaGVpZ2h0PScyMDAiPjxmY2x1dGVyIGlkPSdub2lzZSc+PGZlVHVyYnVsZW5jZSB0eXBlPSdmcmFjdGFsTm9pc2UnIGJhc2VGcmVxdWVuY3k9JzAuOScgbnVtT2N0YXZlcz0nMicgc3RpdGNoVGlsZXM9J3N0aXRjaCcvPjwvZmlsdGVyPjxyZWN0IHdpZHRoPScxMDAlJyBoZWlnaHQ9JzEwMCUnIGZpbHRlcj0ndXJsKCNub2lzZScpJy8+PC9zdmc+\")",
        }}
      />

      <div ref={logoRef} className="relative flex flex-col items-center gap-6">
        <div className="relative h-16 w-16 sm:h-20 sm:w-20">
          <Image
            src={darkMode ? "/images/mark-white.png" : "/images/mark-black.png"}
            alt=""
            fill
            sizes="80px"
            className="object-contain"
            priority
          />
        </div>
        <h1 className="type-display text-bone">
          MANGOSTA
        </h1>
      </div>

      <div className="mt-10 flex items-center gap-4 font-mono text-xs tracking-[0.2em] text-stone">
        <span ref={counterRef}>00</span>
        <div className="relative h-px w-32 overflow-hidden bg-line sm:w-48">
          <div
            ref={lineRef}
            className="absolute inset-y-0 left-0 w-full origin-left scale-x-0 bg-bone"
          />
        </div>
        <span>100</span>
      </div>
    </div>
  );
}
