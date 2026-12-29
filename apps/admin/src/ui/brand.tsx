"use client";

import { useEffect, useId, useState } from "react";
import gold from "@/assets/mark-gold.webp";
import black from "@/assets/mark-black.webp";

/** The two pen strokes of the Sterzo signature, on the 765 x 915 canvas of the artwork. */
const LETTER = "M360,676 C372,560 379,440 385,345 C394,205 408,60 428,4 C470,90 545,235 594,360 C640,470 655,590 618,665 C570,775 440,846 300,862 C250,867 200,863 152,857";
const BAR = "M-4,410 C90,384 250,379 383,374 C500,371 680,370 770,346";

/** A line of light keeps writing the letter. */
export function Loader({ className = "h-14" }: { className?: string }) {
  return (
    <svg viewBox="-30 -20 830 950" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth={36} className={`loader ${className}`} aria-hidden>
      <g opacity={0.2}>
        <path d={LETTER} />
        <path d={BAR} />
      </g>
      <path className="write" d={LETTER} pathLength={100} />
      <path className="write bar" d={BAR} pathLength={100} />
    </svg>
  );
}

/** The real artwork, uncovered by the pen: the letter, the bar, then the name. */
export function Signature({ className = "h-40" }: { className?: string }) {
  const id = useId();
  const image = (src: string, look: string) => <image href={src} width={765} height={915} className={look} />;
  return (
    <svg viewBox="0 0 765 915" className={`signature ${className}`} role="img" aria-label="Sterzo Automobili">
      <mask id={id} maskUnits="userSpaceOnUse" x={-20} y={-20} width={805} height={955}>
        <g fill="none" stroke="#fff" strokeWidth={30} strokeLinecap="round">
          <path className="pen" d={LETTER} pathLength={100} />
          <path className="pen pen-bar" d={BAR} pathLength={100} />
        </g>
      </mask>
      <g mask={`url(#${id})`}>
        {image(gold.src, "hidden dark:block")}
        {image(black.src, "dark:hidden")}
      </g>
      <g className="name">
        {image(gold.src, "hidden dark:block")}
        {image(black.src, "dark:hidden")}
      </g>
    </svg>
  );
}

/** Once for each visit; app/layout.tsx decides before the first paint. It never delays the page behind it, and a click or a key skips it. */
export function Splash() {
  const [step, setStep] = useState<"off" | "on" | "leaving">("off");
  useEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains("opening")) return;
    // The class goes one frame later, when the splash itself covers the page.
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("opening")));
    sessionStorage.setItem("sterzo_splash", "1");
    setStep("on");
    const leave = () => setStep((s) => (s === "on" ? "leaving" : s));
    const timer = setTimeout(leave, 1650);
    window.addEventListener("keydown", leave, { once: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", leave);
    };
  }, []);
  if (step === "off") return null;
  return (
    <div
      onClick={() => setStep("leaving")}
      onTransitionEnd={() => setStep("off")}
      className={`fixed inset-0 z-[70] grid place-items-center bg-page transition-opacity duration-300 ${step === "leaving" ? "pointer-events-none opacity-0" : ""}`}
    >
      <Signature className="h-48" />
    </div>
  );
}
