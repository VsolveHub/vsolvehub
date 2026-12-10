// Ported from frontend/packages/ui/src/photo-viewer.tsx
import Svg, { Line, Polyline } from "react-native-svg";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { cn } from "./cn";
import { useT } from "./i18n";
import { Text } from "./text";
import { COLOR_TOKENS } from "./tokens";

export interface ViewerPhoto {
  url: string;
  alt: string;
}

/** How far a finger must travel sideways before it counts as a swipe. */
const SWIPE_DISTANCE = 40;
const MAX_ZOOM = 4;
const TAP_ZOOM = 2.5;
const DOUBLE_TAP_MS = 280;
const CLOSE_DRAG = 120;

type View2 = { scale: number; x: number; y: number };
const RESET: View2 = { scale: 1, x: 0, y: 0 };
function Icon({ size, children }: { size: number; children: React.ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.white} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </Svg>
  );
}
const X = ({ size }: { size: number; color?: string }) => (
  <Icon size={size}>
    <Line x1={18} y1={6} x2={6} y2={18} />
    <Line x1={6} y1={6} x2={18} y2={18} />
  </Icon>
);
const ChevronLeft = ({ size }: { size: number; color?: string }) => (
  <Icon size={size}>
    <Polyline points="15 18 9 12 15 6" />
  </Icon>
);
const ChevronRight = ({ size }: { size: number; color?: string }) => (
  <Icon size={size}>
    <Polyline points="9 18 15 12 9 6" />
  </Icon>
);
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function distance(event: GestureResponderEvent): number {
  const [a, b] = event.nativeEvent.touches;
  return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
}

/**
 * Photos full screen: swipe between them, pinch or double-tap to zoom, drag down to close, and
 * arrows on a wide screen. The same behaviour as the website's viewer.
 */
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
  index: number;
  onIndexChange: (index: number) => void;
  /** What the photos are of, for the viewer's name. */
  title: string;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const count = photos.length;
  const safeIndex = Math.min(Math.max(index, 0), Math.max(count - 1, 0));
  const current = photos[safeIndex];
  const [view, setView] = useState<View2>(RESET);
  const [dragY, setDragY] = useState(0);

  // A different photo starts unzoomed.
  useEffect(() => setView(RESET), [safeIndex, open]);

  const state = useRef({ view, count, safeIndex, width, height });
  state.current = { view, count, safeIndex, width, height };
  const go = (delta: number) => {
    const { count: n, safeIndex: i } = state.current;
    if (n > 1) onIndexChange((i + delta + n) % n);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const closeRef = useRef(() => onOpenChange(false));
  closeRef.current = () => onOpenChange(false);

  const gesture = useRef<{ pinch: { distance: number; scale: number } | null; panFrom: View2; lastTap: number }>({
    pinch: null,
    panFrom: RESET,
    lastTap: 0,
  });

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          const g = gesture.current;
          g.panFrom = state.current.view;
          g.pinch = event.nativeEvent.touches.length > 1 ? { distance: distance(event), scale: state.current.view.scale } : null;
        },
        onPanResponderMove: (event, move) => {
          const g = gesture.current;
          const { view: v, width: w, height: h } = state.current;
          if (event.nativeEvent.touches.length > 1) {
            if (!g.pinch) g.pinch = { distance: distance(event), scale: v.scale };
            const scale = clamp((g.pinch.scale * distance(event)) / (g.pinch.distance || 1), 1, MAX_ZOOM);
            setView((cur) => (scale <= 1 ? RESET : { ...cur, scale }));
            return;
          }
          if (v.scale > 1) {
            const maxX = ((v.scale - 1) * w) / 2;
            const maxY = ((v.scale - 1) * h) / 2;
            setView({ scale: v.scale, x: clamp(g.panFrom.x + move.dx, -maxX, maxX), y: clamp(g.panFrom.y + move.dy, -maxY, maxY) });
          } else if (move.dy > 0 && move.dy > Math.abs(move.dx)) {
            setDragY(move.dy);
          }
        },
        onPanResponderRelease: (_event, move) => {
          const g = gesture.current;
          const { view: v } = state.current;
          g.pinch = null;
          setDragY(0);
          if (Math.abs(move.dx) < 6 && Math.abs(move.dy) < 6) {
            // A tap: two in a row zoom in, and back out.
            const now = Date.now();
            if (now - g.lastTap < DOUBLE_TAP_MS) {
              setView(v.scale > 1 ? RESET : { scale: TAP_ZOOM, x: 0, y: 0 });
              g.lastTap = 0;
            } else {
              g.lastTap = now;
            }
            return;
          }
          if (v.scale > 1) return;
          if (move.dy > CLOSE_DRAG && move.dy > Math.abs(move.dx)) closeRef.current();
          else if (Math.abs(move.dx) >= SWIPE_DISTANCE && Math.abs(move.dx) > Math.abs(move.dy) * 1.5) {
            goRef.current(move.dx < 0 ? 1 : -1);
          }
        },
        onPanResponderTerminate: () => {
          gesture.current.pinch = null;
          setDragY(0);
        },
      }),
    [],
  );

  if (count === 0) return null;
  const wide = width >= 640;

  return (
    <Modal visible={open} transparent={false} animationType="fade" onRequestClose={() => onOpenChange(false)} statusBarTranslucent>
      <View accessibilityViewIsModal accessibilityLabel={t("ui.photos.viewerTitle", { title })} className="flex-1 bg-navy-950">
        <View className="flex-row items-center justify-between gap-2 px-2 pb-1" style={{ paddingTop: Math.max(insets.top, 8) }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("ui.photos.close")}
            onPress={() => onOpenChange(false)}
            className="size-11 items-center justify-center rounded-full active:bg-white/10"
          >
            <X size={24} color={COLOR_TOKENS.white} />
          </Pressable>
          <Text accessibilityLiveRegion="polite" className="px-3 text-sm font-semibold text-white/85">
            {safeIndex + 1} / {count}
          </Text>
        </View>

        <View className="relative min-h-0 flex-1 overflow-hidden" {...responder.panHandlers}>
          {current ? (
            <View
              pointerEvents="none"
              style={{
                flex: 1,
                opacity: dragY ? Math.max(0.4, 1 - dragY / 400) : 1,
                transform: [{ translateX: view.x }, { translateY: view.y + dragY }, { scale: view.scale }],
              }}
            >
              <Image source={{ uri: current.url }} accessibilityLabel={current.alt} resizeMode="contain" style={{ flex: 1 }} />
            </View>
          ) : null}

          {count > 1 && wide ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("ui.photos.previous")}
                onPress={() => go(-1)}
                className="absolute left-3 top-1/2 -mt-6 size-12 items-center justify-center rounded-full bg-white/10 active:bg-white/20"
              >
                <ChevronLeft size={24} color={COLOR_TOKENS.white} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("ui.photos.next")}
                onPress={() => go(1)}
                className="absolute right-3 top-1/2 -mt-6 size-12 items-center justify-center rounded-full bg-white/10 active:bg-white/20"
              >
                <ChevronRight size={24} color={COLOR_TOKENS.white} />
              </Pressable>
            </>
          ) : null}
        </View>

        {count > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="shrink-0 grow-0"
            contentContainerClassName={cn("gap-2 px-3 pt-2", wide && "flex-grow justify-center")}
            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 12) }}
          >
            {photos.map((item, i) => (
              <Pressable
                key={`${item.url}-${i}`}
                accessibilityRole="button"
                accessibilityLabel={t("ui.photos.show", { n: i + 1 })}
                accessibilityState={{ selected: i === safeIndex }}
                onPress={() => onIndexChange(i)}
                className={cn(
                  "h-14 w-[4.5rem] overflow-hidden rounded-control border-2",
                  i === safeIndex ? "border-white" : "border-transparent opacity-70",
                )}
              >
                <Image source={{ uri: item.url }} resizeMode="cover" style={{ width: "100%", height: "100%" }} />
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <View style={{ height: Math.max(insets.bottom, 12) }} />
        )}
      </View>
    </Modal>
  );
}
