"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { cn } from "./cn";
import { useModalDialog } from "./dialog";
import { useTOrDefault } from "./i18n";

/**
 * Photos people take on their phones, shown whole.
 *
 * A frame of fixed shape used to crop every photo to fill it: an upright phone photo lost the
 * head of whoever was in it, a wide room lost its ends, and nobody could see the photo as it
 * was taken. Three pieces fix that, for every app:
 *
 * - `WholePhoto` fits the photo inside its frame and fills the space around it with the same
 *   photo, blurred, so frames keep their size without empty bars.
 * - `useSwipe` turns a sideways swipe on a gallery into "next photo" while the page still
 *   scrolls up and down under the same finger.
 * - `PhotoViewer` opens the photos full screen: swipe between them, pinch or double-tap to
 *   zoom, drag down to close, arrow keys and Esc on a computer.
 */

export interface ViewerPhoto {
  url: string;
  alt: string;
}

/** A photo, whole: fitted inside its frame, with the same photo blurred behind it. */
export function WholePhoto({
  src,
  alt,
  className,
  loading = "lazy",
  onError,
}: {
  src: string;
  alt: string;
  /** Size, corners and border of the frame. */
  className?: string;
  /** `eager` for the first photo on a page, which is what people look at first. */
  loading?: "lazy" | "eager";
  onError?: () => void;
}) {
  return (
    <span className={cn("relative block overflow-hidden bg-surface-sunken", className)}>
      {/* Both layers load the same address, so the browser fetches it once. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        aria-hidden
        loading={loading}
        className="absolute inset-0 size-full scale-110 object-cover opacity-60 blur-xl"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} loading={loading} onError={onError} className="relative size-full object-contain" />
    </span>
  );
}

/** How far a finger must travel sideways before it counts as a swipe, in CSS pixels. */
const SWIPE_DISTANCE = 40;

/**
 * Sideways swipes on a gallery frame. Give the frame `touch-pan-y` so the page keeps scrolling
 * vertically; the browser then leaves sideways movement to these handlers.
 */
export function useSwipe({ onPrevious, onNext }: { onPrevious: () => void; onNext: () => void }) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiped = useRef(false);
  return {
    handlers: {
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        // Every new press starts clean: a browser often sends no click after a swipe, and the
        // next tap must still open the photo.
        swiped.current = false;
        // A mouse clicks and drags to select; only fingers and pens swipe.
        if (event.pointerType === "mouse") return;
        start.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
      },
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
        const from = start.current;
        start.current = null;
        if (!from || from.id !== event.pointerId) return;
        const dx = event.clientX - from.x;
        const dy = event.clientY - from.y;
        if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        swiped.current = true;
        if (dx < 0) onNext();
        else onPrevious();
      },
      onPointerCancel: () => {
        start.current = null;
      },
    },
    /** True, once, when the click that follows was the end of a swipe rather than a tap. */
    consumeSwipe: () => {
      const was = swiped.current;
      swiped.current = false;
      return was;
    },
  };
}

type View = { scale: number; x: number; y: number };
const RESET: View = { scale: 1, x: 0, y: 0 };
const MAX_ZOOM = 4;
const TAP_ZOOM = 2.5;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Keeps a zoomed photo from being dragged out of its stage. */
function bounded(view: View, stage: DOMRect | null): View {
  if (view.scale <= 1 || !stage) return RESET;
  const maxX = ((view.scale - 1) * stage.width) / 2;
  const maxY = ((view.scale - 1) * stage.height) / 2;
  return { scale: view.scale, x: clamp(view.x, -maxX, maxX), y: clamp(view.y, -maxY, maxY) };
}

/**
 * Touch, pen and mouse on the full-screen stage: one finger swipes (or pans once zoomed), two
 * fingers pinch, a double tap zooms in and back out, and a drag down closes.
 */
function usePhotoGestures({
  view,
  setView,
  onPrevious,
  onNext,
  onClose,
}: {
  view: View;
  setView: (next: View | ((current: View) => View)) => void;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; scale: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const lastTap = useRef(0);
  const lastPointer = useRef<string>("mouse");
  const [active, setActive] = useState(false);

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const toggleZoom = () => setView((current) => (current.scale > 1 ? RESET : { scale: TAP_ZOOM, x: 0, y: 0 }));

  return {
    active,
    handlers: {
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        lastPointer.current = event.pointerType;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        setActive(true);
        if (pointers.current.size === 2) {
          pinch.current = { distance: spread(), scale: view.scale };
          start.current = null;
        } else if (pointers.current.size === 1) {
          start.current = { x: event.clientX, y: event.clientY };
        }
      },
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
        const previous = pointers.current.get(event.pointerId);
        if (!previous) return;
        const next = { x: event.clientX, y: event.clientY };
        pointers.current.set(event.pointerId, next);
        const stage = event.currentTarget.getBoundingClientRect();
        if (pinch.current && pointers.current.size >= 2) {
          const pinchStart = pinch.current;
          const scale = clamp((pinchStart.scale * spread()) / (pinchStart.distance || 1), 1, MAX_ZOOM);
          setView((current) => bounded({ ...current, scale }, stage));
        } else if (view.scale > 1) {
          setView((current) =>
            bounded({ ...current, x: current.x + next.x - previous.x, y: current.y + next.y - previous.y }, stage),
          );
        }
      },
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
        pointers.current.delete(event.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
        if (pointers.current.size > 0) return;
        setActive(false);
        const from = start.current;
        start.current = null;
        if (!from) return;
        const dx = event.clientX - from.x;
        const dy = event.clientY - from.y;
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
          // A mouse has its own double-click below; this is the finger's double tap.
          if (event.pointerType === "mouse") return;
          const now = Date.now();
          if (now - lastTap.current < 300) {
            lastTap.current = 0;
            toggleZoom();
          } else {
            lastTap.current = now;
          }
          return;
        }
        // Zoomed in, a drag looks around the photo rather than leaving it.
        if (view.scale > 1) return;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) onNext();
          else onPrevious();
        } else if (dy > 90 && dy > Math.abs(dx) * 1.5) {
          onClose();
        }
      },
      onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => {
        pointers.current.delete(event.pointerId);
        if (pointers.current.size === 0) {
          setActive(false);
          start.current = null;
          pinch.current = null;
        }
      },
      onDoubleClick: () => {
        if (lastPointer.current === "mouse") toggleZoom();
      },
    },
  };
}

/** The photos, full screen, one at a time. */
export function PhotoViewer({
  open,
  onOpenChange,
  photos,
  index,
  onIndexChange,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  photos: readonly ViewerPhoto[];
  /** The photo on screen; the gallery that opened the viewer keeps it, so both stay on the same photo. */
  index: number;
  onIndexChange: (index: number) => void;
  /** What the photos are of, for the viewer's name. */
  title: string;
}) {
  const tf = useTOrDefault();
  const ref = useModalDialog(open, onOpenChange);
  const strip = useRef<HTMLDivElement>(null);
  const count = photos.length;
  const current = clamp(index, 0, Math.max(count - 1, 0));
  const photo = photos[current];
  const [zoom, setZoom] = useState<{ key: string; view: View }>({ key: "", view: RESET });
  // A new photo, or a new opening, always starts unzoomed.
  const viewKey = `${open}:${current}`;
  const view = zoom.key === viewKey ? zoom.view : RESET;
  const setView = (next: View | ((value: View) => View)) =>
    setZoom((state) => {
      const base = state.key === viewKey ? state.view : RESET;
      return { key: viewKey, view: typeof next === "function" ? next(base) : next };
    });

  const go = (delta: number) => {
    if (count > 1) onIndexChange((current + delta + count) % count);
  };
  const gestures = usePhotoGestures({
    view,
    setView,
    onPrevious: () => go(-1),
    onNext: () => go(1),
    onClose: () => onOpenChange(false),
  });

  // The photos either side load while this one is looked at, so a swipe lands on a ready photo.
  useEffect(() => {
    if (!open || count < 2) return;
    for (const delta of [1, -1]) {
      const neighbour = photos[(current + delta + count) % count];
      if (neighbour) new Image().src = neighbour.url;
    }
  }, [open, current, count, photos]);

  // The strip keeps the photo on screen in view.
  useEffect(() => {
    if (!open) return;
    strip.current
      ?.querySelector<HTMLElement>('[aria-current="true"]')
      ?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [open, current]);

  const control =
    "grid size-11 shrink-0 place-items-center rounded-full text-white transition hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

  return (
    <dialog
      ref={ref}
      aria-label={tf("ui.photos.viewerTitle", "Photos of {title}", { title })}
      // The viewer often opens from inside a sheet. React passes these events up its own tree,
      // so without this an Escape here would also reach the sheet's handler, and an arrow key
      // would move the gallery behind as well as the viewer.
      onCancel={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          event.stopPropagation();
          go(-1);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          event.stopPropagation();
          go(1);
        }
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-navy-950 p-0 text-white backdrop:bg-navy-950"
    >
      {open && photo ? (
        <div className="flex h-full flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 px-2 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <button
              type="button"
              aria-label={tf("ui.photos.close", "Close photos")}
              onClick={() => onOpenChange(false)}
              className={control}
            >
              <X className="size-6" aria-hidden />
            </button>
            <p aria-live="polite" className="px-3 text-sm font-semibold tabular-nums text-white/85">
              {current + 1} / {count}
            </p>
          </div>

          <div
            className="relative min-h-0 flex-1 touch-none select-none overflow-hidden"
            {...gestures.handlers}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.url}
              alt={photo.alt}
              draggable={false}
              className={cn(
                "absolute inset-0 size-full object-contain",
                gestures.active ? "" : "transition-transform duration-200 ease-out",
                view.scale > 1 ? "cursor-grab" : "cursor-zoom-in",
              )}
              style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})` }}
            />
            {count > 1 ? (
              <>
                {/* A phone swipes; the buttons are for a mouse and a keyboard. */}
                <button
                  type="button"
                  aria-label={tf("ui.photos.previous", "Previous photo")}
                  onClick={() => go(-1)}
                  className={cn(control, "absolute left-3 top-1/2 hidden size-12 -translate-y-1/2 bg-white/10 sm:grid")}
                >
                  <ChevronLeft className="size-6" aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label={tf("ui.photos.next", "Next photo")}
                  onClick={() => go(1)}
                  className={cn(control, "absolute right-3 top-1/2 hidden size-12 -translate-y-1/2 bg-white/10 sm:grid")}
                >
                  <ChevronRight className="size-6" aria-hidden />
                </button>
              </>
            ) : null}
          </div>

          {count > 1 ? (
            <div
              ref={strip}
              className="flex shrink-0 gap-2 overflow-x-auto px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:justify-center"
            >
              {photos.map((item, i) => (
                <button
                  key={`${item.url}-${i}`}
                  type="button"
                  aria-label={tf("ui.photos.show", "Show photo {n}", { n: i + 1 })}
                  aria-current={i === current ? "true" : undefined}
                  onClick={() => onIndexChange(i)}
                  className={cn(
                    "relative size-14 shrink-0 overflow-hidden rounded-control border-2 transition",
                    i === current ? "border-white" : "border-transparent opacity-60 hover:opacity-100",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.url} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div>
          ) : (
            <div className="shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]" />
          )}
        </div>
      ) : null}
    </dialog>
  );
}
