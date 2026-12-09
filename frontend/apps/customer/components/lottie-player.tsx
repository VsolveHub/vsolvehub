"use client";

import dynamic from "next/dynamic";

/**
 * A Lottie animation, client-only and skipped where a canvas is not available (tests, old
 * browsers). Same loader as booking-hero.tsx.
 */
export const LottiePlayer = dynamic(
  () => {
    if (typeof window === "undefined") return Promise.resolve(() => null);
    try {
      const canvas = document.createElement("canvas");
      if (!canvas?.getContext?.("2d")) return Promise.resolve(() => null);
    } catch {
      return Promise.resolve(() => null);
    }
    return import("lottie-react").then((mod) => mod.Lottie);
  },
  { ssr: false, loading: () => null },
);

/** The device asks for less motion: show the end state, play nothing. */
export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
