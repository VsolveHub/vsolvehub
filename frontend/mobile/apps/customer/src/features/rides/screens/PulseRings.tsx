import { useEffect, useState } from "react";
import { Circle } from "react-native-maps";

import type { LatLng } from "../polyline";

const RING_BLUE = "37, 99, 235";
const MIN_M = 40;
const MAX_M = 360;
/** One ring grows and fades over this long; the second starts half a cycle later. */
const CYCLE_MS = 2400;
const TICK_MS = 120;

function ring(phase: number, key: string, center: LatLng) {
  const fade = 1 - phase;
  return (
    <Circle
      key={key}
      center={center}
      radius={MIN_M + phase * (MAX_M - MIN_M)}
      strokeWidth={2}
      strokeColor={`rgba(${RING_BLUE}, ${(0.6 * fade).toFixed(2)})`}
      fillColor={`rgba(${RING_BLUE}, ${(0.18 * fade).toFixed(2)})`}
    />
  );
}

/**
 * Soft rings spreading from the pickup while we look for a captain. With "remove animations" on
 * they stand still as one ring.
 */
export function PulseRings({ center, reduceMotion }: { center: LatLng; reduceMotion: boolean }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (reduceMotion) return;
    const timer = setInterval(() => setElapsed((ms) => ms + TICK_MS), TICK_MS);
    return () => clearInterval(timer);
  }, [reduceMotion]);

  if (reduceMotion) return ring(0.5, "still", center);
  const first = (elapsed % CYCLE_MS) / CYCLE_MS;
  const second = ((elapsed + CYCLE_MS / 2) % CYCLE_MS) / CYCLE_MS;
  return (
    <>
      {ring(first, "a", center)}
      {ring(second, "b", center)}
    </>
  );
}
