"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Expand } from "lucide-react";
import { PhotoViewer, ProgressiveImage, WholePhoto, useSwipe } from "@vsolve/ui";

import type { StayProperty } from "../model";

type StayMedia = StayProperty["media"][number];

function orderedMedia(media: StayMedia[]): StayMedia[] {
  return [...media]
    .filter((item) => Boolean(item.url))
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
}

interface StayImageGalleryProps {
  media: StayMedia[];
  title: string;
  className?: string;
  /** `contain` shows the whole photo on white, for a product; rooms show whole over a blurred fill. */
  fit?: "cover" | "contain";
}

const arrow =
  "absolute top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface/90 text-text shadow-xs backdrop-blur-sm transition hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring sm:grid";

/**
 * The photos at the top of a stay or rental page.
 *
 * Hosts take these on their phones, often upright, so the frame never crops them: the whole
 * photo sits over a blurred copy of itself. A phone swipes between photos and taps one to open
 * it full screen, where it can be pinched and zoomed; a computer has arrows and the keyboard.
 */
export function StayImageGallery({ media, title, className, fit = "cover" }: StayImageGalleryProps) {
  const slides = orderedMedia(media);
  const [index, setIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);

  useEffect(() => {
    setIndex(0);
  }, [slides.length]);

  const go = useCallback(
    (delta: number) => {
      if (slides.length < 2) return;
      setIndex((current) => (current + delta + slides.length) % slides.length);
    },
    [slides.length],
  );
  const swipe = useSwipe({ onPrevious: () => go(-1), onNext: () => go(1) });

  const position = Math.min(index, slides.length - 1);
  const current = slides[position];
  if (!current) return null;
  const altFor = (item: StayMedia) => item.caption?.trim() || title;
  const caption = altFor(current);
  const count = slides.length;

  return (
    <div className={`flex flex-col gap-2 ${className ?? ""}`}>
      <div
        className="relative aspect-[4/3] touch-pan-y overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface-sunken outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring sm:aspect-[16/10]"
        role="region"
        aria-roledescription="carousel"
        aria-label={`${title} photos`}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            go(-1);
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            go(1);
          }
        }}
        {...swipe.handlers}
      >
        {fit === "contain" ? (
          <ProgressiveImage
            src={current.url}
            alt={caption}
            containerClassName="size-full"
            className="size-full bg-white object-contain p-3"
          />
        ) : (
          <WholePhoto src={current.url} alt={caption} loading="eager" className="size-full" />
        )}

        {/* The whole photo is the way in to the full-screen view. */}
        <button
          type="button"
          aria-label={`Open photo ${position + 1} of ${count} full screen`}
          onClick={() => {
            if (!swipe.consumeSwipe()) setViewerOpen(true);
          }}
          className="absolute inset-0 cursor-zoom-in focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-focus-ring"
        />

        {count > 1 ? (
          <>
            {/* A phone swipes; the arrows are for a mouse. */}
            <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className={`${arrow} left-3`}>
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next photo" className={`${arrow} right-3`}>
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </>
        ) : null}

        <span
          aria-hidden
          className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-navy-900/80 px-2.5 py-1 text-xs font-semibold tabular-nums text-white shadow-xs backdrop-blur-sm"
        >
          <Expand className="size-3.5" />
          {count > 1 ? `${position + 1} / ${count}` : null}
        </span>
      </div>

      {count > 1 ? (
        <div className="flex gap-2 overflow-x-auto py-1">
          {slides.map((item, idx) => (
            <button
              key={item.id ?? idx}
              type="button"
              onClick={() => setIndex(idx)}
              aria-label={`Show photo ${idx + 1}`}
              aria-current={idx === position ? "true" : undefined}
              className={`relative min-h-11 aspect-[16/10] w-20 shrink-0 overflow-hidden rounded-control border transition ${
                idx === position
                  ? "border-action ring-2 ring-action/40"
                  : "border-line opacity-70 hover:opacity-100"
              }`}
            >
              <ProgressiveImage
                src={item.url}
                alt=""
                containerClassName="size-full"
                className={fit === "contain" ? "size-full bg-white object-contain" : "size-full object-cover"}
              />
            </button>
          ))}
        </div>
      ) : null}

      {/* Outside the frame, so the viewer's keys and swipes never reach the frame's own. */}
      <PhotoViewer
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        photos={slides.map((item) => ({ url: item.url, alt: altFor(item) }))}
        index={position}
        onIndexChange={setIndex}
        title={title}
      />
    </div>
  );
}
