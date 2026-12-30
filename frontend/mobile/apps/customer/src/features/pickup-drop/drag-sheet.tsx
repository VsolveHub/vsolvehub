import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@vsolve/mobile-ui";
import { Animated, PanResponder, View, useWindowDimensions } from "react-native";

import { pickup } from "./styles";

/**
 * Collapsed: the handle, the route line, two vehicles and the Book button, as the preview's sheet.
 * The map above stays in view.
 */
export const SHEET_COLLAPSED = 340;
const EXPANDED_SHARE = 0.75;
const FLICK = 0.5;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * A bottom sheet the rider drags up for the whole list and down for more map. The `footer` (the
 * Book button) stays at the bottom in both sizes. A tap on the handle also toggles it.
 */
export function DragSheet({
  children,
  footer,
  reduceMotion,
  bottomInset,
  label = "Drag to see more vehicles",
}: {
  children: ReactNode;
  footer?: ReactNode;
  reduceMotion: boolean;
  bottomInset: number;
  label?: string;
}) {
  const { height: windowHeight } = useWindowDimensions();
  const expanded = Math.max(SHEET_COLLAPSED, Math.round(windowHeight * EXPANDED_SHARE));
  // What the drag handlers need to know, kept apart from render.
  const dragRef = useRef({ start: SHEET_COLLAPSED, settled: SHEET_COLLAPSED, top: expanded, reduce: reduceMotion });
  useEffect(() => {
    dragRef.current.top = expanded;
    dragRef.current.reduce = reduceMotion;
  }, [expanded, reduceMotion]);

  const [height] = useState(() => new Animated.Value(SHEET_COLLAPSED));

  // The handlers read `dragRef` only when a finger moves, never while rendering.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => {
    const settle = (to: number) => {
      dragRef.current.settled = to;
      if (dragRef.current.reduce) height.setValue(to);
      else Animated.spring(height, { toValue: to, bounciness: 0, useNativeDriver: false }).start();
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        height.stopAnimation((value) => {
          dragRef.current.start = value;
        });
      },
      onPanResponderMove: (_, g) =>
        height.setValue(clamp(dragRef.current.start - g.dy, SHEET_COLLAPSED, dragRef.current.top)),
      onPanResponderRelease: (_, g) => {
        const top = dragRef.current.top;
        if (Math.abs(g.dy) < 4) return settle(dragRef.current.settled === top ? SHEET_COLLAPSED : top);
        const now = clamp(dragRef.current.start - g.dy, SHEET_COLLAPSED, top);
        if (g.vy < -FLICK) return settle(top);
        if (g.vy > FLICK) return settle(SHEET_COLLAPSED);
        settle(now > (SHEET_COLLAPSED + top) / 2 ? top : SHEET_COLLAPSED);
      },
    });
  });

  return (
    <Animated.View
      style={{ height, maxHeight: "90%", paddingBottom: Math.max(bottomInset, 12) }}
      className={cn(pickup.sheet, "absolute bottom-0 left-0 right-0 overflow-hidden border border-line bg-surface shadow-2xl")}
    >
      <View
        {...pan.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        className="min-h-touch items-center justify-center"
      >
        <View className="h-1.5 w-10 rounded-full bg-line-strong" />
      </View>
      <View className="flex-1 px-3">{children}</View>
      {footer ? <View className="px-3 pt-1">{footer}</View> : null}
    </Animated.View>
  );
}
