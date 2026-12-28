// A past or current trip as the captain's Rides tab and Trip details show it
// (Partner-Captain-Premium-V3.html): its name, status, earnings, the rider's stars and a sketch of
// the route.
import { COLOR_TOKENS, PALETTE, Text, useT } from "@vsolve/mobile-ui";
import { Star } from "lucide-react-native";
import { useMemo } from "react";
import { View } from "react-native";
import Svg, { Circle, Polyline, Rect } from "react-native-svg";

import { decodePolyline, sketchRoute } from "../polyline";
import type { RideHistoryRow } from "../queries";
import { Tag, vehicleLabel, type Tone } from "./captain-kit";

/** A trip still on: its row opens the trip screen, not the details. */
export const LIVE_STATES = ["CAPTAIN_ASSIGNED", "CAPTAIN_ARRIVED", "IN_TRIP", "RETURNING"];
/** The build shows earnings only for a completed (or delivered) or returned trip. */
export const EARNING_STATES = ["COMPLETED", "RETURNED"];

/** "Completed", "On the way", "Cancelled"…; a parcel is "Delivered" where a ride is "Completed". */
export function stateKey(trip: Pick<RideHistoryRow, "kind" | "state">): string {
  if (trip.kind === "PARCEL" && trip.state === "COMPLETED") return "rides.state.DELIVERED";
  return `rides.state.${trip.state}`;
}

function stateTone(state: string): Tone {
  if (EARNING_STATES.includes(state)) return "positive";
  if (LIVE_STATES.includes(state)) return "info";
  return "muted";
}

export function StateTag({ trip }: { trip: Pick<RideHistoryRow, "kind" | "state"> }) {
  const t = useT();
  const key = stateKey(trip);
  const label = t(key);
  return <Tag label={label === key ? trip.state : label} tone={stateTone(trip.state)} />;
}

/** "Bike", "Pick up & Drop", "Rental · Cab" or "Outstation · Cab". */
export function useTripName() {
  const t = useT();
  return (trip: Pick<RideHistoryRow, "kind" | "vehicle_type">) => {
    const vehicle = vehicleLabel(t, trip.vehicle_type);
    if (trip.kind === "PARCEL") return t("rides.trip.parcel");
    if (trip.kind === "RENTAL") return t("rides.trip.rental", { vehicle });
    if (trip.kind === "OUTSTATION") return t("rides.trip.outstation", { vehicle });
    return vehicle;
  };
}

/** The stars the rider gave, gold, read out as one sentence. */
export function Stars({ count, all = false }: { count: number; all?: boolean }) {
  const t = useT();
  return (
    <View accessible accessibilityLabel={t("rides.trip.stars", { count })} className="flex-row items-center gap-0.5">
      {Array.from({ length: all ? count : 1 }, (_, index) => (
        <Star key={index} size={14} color={PALETTE.signal[400]} fill={PALETTE.signal[400]} />
      ))}
      {all ? null : <Text className="text-sm font-bold text-text">{count}</Text>}
    </View>
  );
}

const SKETCH_W = 72;
const SKETCH_H = 52;

/**
 * The route as a small line, the pickup's green ring to the drop's orange square, with no map under
 * it: the preview's `.sketch`. A rental, with no drop, is the pickup alone.
 */
export function RouteSketch({ polyline, single = false }: { polyline: string; single?: boolean }) {
  const route = useMemo(() => decodePolyline(polyline), [polyline]);
  const points = useMemo(() => sketchRoute(route, SKETCH_W, SKETCH_H, 9), [route]);
  const start = points[0];
  const end = points[points.length - 1];
  const line = !single && points.length > 1 && start && end;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="overflow-hidden rounded-xl bg-canvas"
      style={{ width: SKETCH_W, height: SKETCH_H }}
    >
      <Svg width={SKETCH_W} height={SKETCH_H}>
        {line ? (
          <>
            <Polyline
              points={points.map((point) => `${point.x},${point.y}`).join(" ")}
              fill="none"
              stroke={PALETTE.navy[700]}
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Rect x={end.x - 4.5} y={end.y - 4.5} width={9} height={9} rx={2} fill={COLOR_TOKENS.action} />
            <Circle cx={start.x} cy={start.y} r={4} fill={COLOR_TOKENS.surface} stroke={COLOR_TOKENS.success} strokeWidth={3} />
          </>
        ) : (
          <Circle
            cx={start?.x ?? SKETCH_W / 2}
            cy={start?.y ?? SKETCH_H / 2}
            r={4}
            fill={COLOR_TOKENS.surface}
            stroke={COLOR_TOKENS.success}
            strokeWidth={3}
          />
        )}
      </Svg>
    </View>
  );
}
