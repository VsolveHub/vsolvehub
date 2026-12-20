// Ported from frontend/packages/ui/src/photo-viewer.tsx
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import {
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Line, Polyline } from "react-native-svg";

import { cn } from "./cn";
import { Text } from "./text";
import { PALETTE } from "./tokens";

/**
 * Photos people take on their phones, shown whole (Stays and, soon, the Partner app's rooms).
 *
 * A frame of fixed shape used to crop every photo to fill it: an upright phone photo lost the
 * head of whoever was in it. Three pieces fix that, as on the website:
 *
 * - `WholePhoto` fits the photo inside its frame and fills the space around it with the same
 *   photo, blurred, so frames keep their size without empty bars.
 * - `useSwipe` turns a sideways swipe on a gallery into "next photo" while the page still
 *   scrolls up and down under the same finger.
 * - `PhotoViewer` opens the photos full screen: swipe between them, pinch or double-tap to
 *   zoom, drag down to close.
 */

export interface ViewerPhoto {
  url: string;
  alt: string;
}

/** A photo, whole: fitted inside its frame, with the same photo blurred behind it. */
export function WholePhoto({
  onError,
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  onError?: () => void;
  /** Size, corners and border of the frame. */
  className?: string;
}) {
  return (
    <View className={cn("overflow-hidden bg-surface-sunken", className)}>
      <Image
        source={{ uri: src }}
        accessible={false}
        contentFit="cover"
        blurRadius={24}
        style={{
          position: "absolute",
          width: "100%",
          height: "100%",
          opacity: 0.6,
          transform: [{ scale: 1.1 }],
        }}
      />
      <Image
        source={{ uri: src }}
        accessibilityLabel={alt}
        onError={onError}
        contentFit="contain"
        style={{ width: "100%", height: "100%" }}
      />
    </View>
  );
}

/** How far a finger must travel sideways before it counts as a swipe, in points. */
export const SWIPE_DISTANCE = 40;

/** A value the gesture handlers read later, always the latest one given to `set`. */
function latest<T>(initial: T) {
  let value = initial;
  return {
    get: () => value,
    set: (next: T) => {
      value = next;
    },
  };
}

/** -1 (previous), 1 (next) or 0 (not a swipe): sideways enough, and more sideways than down. */
export function swipeDirection(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5)
    return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * Sideways swipes on a gallery frame. Spread `panHandlers` on the frame: only a mostly
 * sideways movement is taken, so the page keeps scrolling up and down under the same finger,
 * and a plain tap still reaches the button inside the frame.
 */
export function useSwipe({
  onPrevious,
  onNext,
}: {
  onPrevious: () => void;
  onNext: () => void;
}) {
  const [handlers] = useState(() => latest({ onPrevious, onNext }));
  useEffect(() => {
    handlers.set({ onPrevious, onNext });
  });
  const [responder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) =>
        Math.abs(gesture.dx) > 10 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderRelease: (_event, gesture) => {
        const direction = swipeDirection(gesture.dx, gesture.dy);
        if (direction === 1) handlers.get().onNext();
        else if (direction === -1) handlers.get().onPrevious();
      },
    }),
  );
  return { panHandlers: responder.panHandlers };
}

export type ZoomView = { scale: number; x: number; y: number };
export const ZOOM_RESET: ZoomView = { scale: 1, x: 0, y: 0 };
const MAX_ZOOM = 4;
const TAP_ZOOM = 2.5;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** Keeps a zoomed photo from being dragged out of its stage. */
export function boundedView(
  view: ZoomView,
  stage: { width: number; height: number } | null,
): ZoomView {
  if (view.scale <= 1 || !stage) return ZOOM_RESET;
  const maxX = ((view.scale - 1) * stage.width) / 2;
  const maxY = ((view.scale - 1) * stage.height) / 2;
  return {
    scale: view.scale,
    x: clamp(view.x, -maxX, maxX),
    y: clamp(view.y, -maxY, maxY),
  };
}

const spreadOf = (touches: GestureResponderEvent["nativeEvent"]["touches"]) => {
  const [a, b] = touches;
  return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
};

/**
 * The full-screen stage: one finger swipes (or pans once zoomed), two fingers pinch, a double
 * tap zooms in and back out, and a drag down closes.
 */
function usePhotoGestures({
  view,
  setView,
  stage,
  onPrevious,
  onNext,
  onClose,
}: {
  view: ZoomView;
  setView: (next: ZoomView | ((current: ZoomView) => ZoomView)) => void;
  stage: { width: number; height: number } | null;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  // The responder is made once, so everything it reads goes through this ref.
  const [live] = useState(() =>
    latest({ view, setView, stage, onPrevious, onNext, onClose }),
  );
  useEffect(() => {
    live.set({ view, setView, stage, onPrevious, onNext, onClose });
  });
  const [pinch] = useState(() =>
    latest<{ distance: number; scale: number } | null>(null),
  );
  const [last] = useState(() => latest<{ x: number; y: number } | null>(null));
  const [lastTap] = useState(() => latest(0));

  return useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        const touches = event.nativeEvent.touches;
        pinch.set(
          touches.length >= 2
            ? { distance: spreadOf(touches), scale: live.get().view.scale }
            : null,
        );
        last.set(
          touches[0] ? { x: touches[0].pageX, y: touches[0].pageY } : null,
        );
      },
      onPanResponderMove: (event) => {
        const { view: now, setView: update, stage: box } = live.get();
        const touches = event.nativeEvent.touches;
        if (touches.length >= 2) {
          const start = pinch.get() ?? {
            distance: spreadOf(touches),
            scale: now.scale,
          };
          pinch.set(start);
          const scale = clamp(
            (start.scale * spreadOf(touches)) / (start.distance || 1),
            1,
            MAX_ZOOM,
          );
          update((current) => boundedView({ ...current, scale }, box));
          last.set(null);
          return;
        }
        pinch.set(null);
        const point = touches[0];
        if (!point) return;
        const previous = last.get();
        last.set({ x: point.pageX, y: point.pageY });
        if (now.scale > 1 && previous) {
          // Zoomed in, a drag looks around the photo rather than leaving it.
          update((current) =>
            boundedView(
              {
                ...current,
                x: current.x + point.pageX - previous.x,
                y: current.y + point.pageY - previous.y,
              },
              box,
            ),
          );
        }
      },
      onPanResponderRelease: (event, gesture) => {
        pinch.set(null);
        last.set(null);
        const {
          view: now,
          setView: update,
          onPrevious: previous,
          onNext: next,
          onClose: close,
        } = live.get();
        const { dx, dy } = gesture;
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
          const at = event.nativeEvent.timestamp;
          if (at - lastTap.get() < 300) {
            lastTap.set(0);
            update(
              now.scale > 1 ? ZOOM_RESET : { scale: TAP_ZOOM, x: 0, y: 0 },
            );
          } else {
            lastTap.set(at);
          }
          return;
        }
        if (now.scale > 1) return;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) next();
          else previous();
        } else if (dy > 90 && dy > Math.abs(dx) * 1.5) {
          close();
        }
      },
      onPanResponderTerminationRequest: () => false,
    }),
  )[0];
}

/** The viewer's three icons, drawn as in the dialog's close button (this package has no icon set). */
function Glyph({
  kind,
  size,
}: {
  kind: "close" | "previous" | "next";
  size: number;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={PALETTE.warm[0]}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === "close" ? (
        <>
          <Line x1={18} y1={6} x2={6} y2={18} />
          <Line x1={6} y1={6} x2={18} y2={18} />
        </>
      ) : (
        <Polyline
          points={kind === "previous" ? "15 18 9 12 15 6" : "9 18 15 12 9 6"}
        />
      )}
    </Svg>
  );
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
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const count = photos.length;
  const current = clamp(index, 0, Math.max(count - 1, 0));
  const photo = photos[current];
  const [stage, setStage] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [zoom, setZoom] = useState<{ key: string; view: ZoomView }>({
    key: "",
    view: ZOOM_RESET,
  });
  // A new photo, or a new opening, always starts unzoomed.
  const viewKey = `${open}:${current}`;
  const view = zoom.key === viewKey ? zoom.view : ZOOM_RESET;
  const setView = (next: ZoomView | ((value: ZoomView) => ZoomView)) =>
    setZoom((state) => {
      const base = state.key === viewKey ? state.view : ZOOM_RESET;
      return {
        key: viewKey,
        view: typeof next === "function" ? next(base) : next,
      };
    });

  const go = (delta: number) => {
    if (count > 1) onIndexChange((current + delta + count) % count);
  };
  const gestures = usePhotoGestures({
    view,
    setView,
    stage,
    onPrevious: () => go(-1),
    onNext: () => go(1),
    onClose: () => onOpenChange(false),
  });

  // The strip keeps the photo on screen in view.
  const strip = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    if (open)
      strip.current?.scrollTo({
        x: Math.max(current * 64 - width / 2 + 32, 0),
        animated: true,
      });
  }, [open, current, width]);

  const onStageLayout = (event: LayoutChangeEvent) =>
    setStage({
      width: event.nativeEvent.layout.width,
      height: event.nativeEvent.layout.height,
    });
  // The website's arrows are for a mouse (`sm` and up); a phone swipes.
  const showArrows = count > 1 && width >= 640;

  return (
    <Modal
      visible={open && Boolean(photo)}
      animationType="fade"
      transparent={false}
      statusBarTranslucent
      onRequestClose={() => onOpenChange(false)}
    >
      {photo ? (
        <View
          accessibilityLabel={`Photos of ${title}`}
          className="flex-1 bg-navy-900"
          style={{ paddingBottom: Math.max(insets.bottom, 12) }}
        >
          <View
            className="flex-row items-center justify-between gap-2 px-2 pb-1"
            style={{ paddingTop: Math.max(insets.top, 8) }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photos"
              onPress={() => onOpenChange(false)}
              className="size-11 items-center justify-center rounded-full active:bg-white/15"
            >
              <Glyph kind="close" size={24} />
            </Pressable>
            <Text
              accessibilityLiveRegion="polite"
              className="px-3 text-sm font-semibold text-white/85"
            >
              {current + 1} / {count}
            </Text>
          </View>

          <View
            className="min-h-0 flex-1 overflow-hidden"
            onLayout={onStageLayout}
            {...gestures.panHandlers}
          >
            <Image
              source={{ uri: photo.url }}
              accessibilityLabel={photo.alt}
              contentFit="contain"
              style={{
                position: "absolute",
                width: "100%",
                height: "100%",
                transform: [
                  { translateX: view.x },
                  { translateY: view.y },
                  { scale: view.scale },
                ],
              }}
            />
            {showArrows ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous photo"
                  onPress={() => go(-1)}
                  className="absolute left-3 top-1/2 size-12 -translate-y-6 items-center justify-center rounded-full bg-white/10"
                >
                  <Glyph kind="previous" size={24} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next photo"
                  onPress={() => go(1)}
                  className="absolute right-3 top-1/2 size-12 -translate-y-6 items-center justify-center rounded-full bg-white/10"
                >
                  <Glyph kind="next" size={24} />
                </Pressable>
              </>
            ) : null}
          </View>

          {count > 1 ? (
            <ScrollView
              ref={strip}
              horizontal
              showsHorizontalScrollIndicator={false}
              className="grow-0"
              contentContainerClassName={cn(
                "gap-2 px-3 pt-2",
                width >= 640 && "min-w-full justify-center",
              )}
            >
              {photos.map((item, i) => (
                <Pressable
                  key={`${item.url}-${i}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Show photo ${i + 1}`}
                  accessibilityState={{ selected: i === current }}
                  onPress={() => onIndexChange(i)}
                  className={cn(
                    "size-14 shrink-0 overflow-hidden rounded-control border-2",
                    i === current
                      ? "border-white"
                      : "border-transparent opacity-60",
                  )}
                >
                  <Image
                    source={{ uri: item.url }}
                    contentFit="cover"
                    style={{ width: "100%", height: "100%" }}
                  />
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
        </View>
      ) : null}
    </Modal>
  );
}
