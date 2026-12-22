import { COLOR_TOKENS } from "@vsolve/mobile-ui";
import { useMemo, useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Polyline, Rect } from "react-native-svg";

import { decodePolyline, sketchRoute } from "../polyline";
import { ROUTE_INK } from "./RideMap";

const PAD = 9;

/**
 * A past trip's route for a list row, drawn as a line with the pickup's green ring and the drop's
 * orange square, the marks the search page uses. No map under it: a map this small was mostly its
 * logo and two big pins. It cannot be touched; a tap goes to the row.
 */
export function RouteThumb({ polyline, height = 96 }: { polyline: string; height?: number }) {
  const route = useMemo(() => decodePolyline(polyline), [polyline]);
  const [width, setWidth] = useState(0);
  const points = useMemo(() => sketchRoute(route, width, height, PAD), [route, width, height]);
  if (route.length < 2) return null;
  const start = points[0];
  const end = points[points.length - 1];
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ height }}
      className="overflow-hidden rounded-xl border border-line bg-surface-sunken"
    >
      {start && end ? (
        <Svg width={width} height={height}>
          <Polyline
            points={points.map((point) => `${point.x},${point.y}`).join(" ")}
            fill="none"
            stroke={ROUTE_INK}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx={start.x} cy={start.y} r={4} fill={COLOR_TOKENS.successSurface} stroke={COLOR_TOKENS.success} strokeWidth={2} />
          <Rect x={end.x - 3.5} y={end.y - 3.5} width={7} height={7} rx={1.5} fill={COLOR_TOKENS.action} />
        </Svg>
      ) : null}
    </View>
  );
}
