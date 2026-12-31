import { useEffect, useState } from "react";
import { Polyline } from "react-native-maps";

import type { LatLng } from "../polyline";

const STEPS = 20;
const STEP_MS = 45;

/**
 * The route, drawn from pickup to drop in about a second. Give it a `key` that changes with the
 * route so a new route starts again. With "remove animations" on it is there at once.
 */
export function DrawnRoute({
  coordinates,
  color,
  casing,
  reduceMotion,
}: {
  coordinates: LatLng[];
  color: string;
  /** A wider line under the route, as the preview's white road edge. */
  casing?: string;
  reduceMotion: boolean;
}) {
  const total = coordinates.length;
  const [shown, setShown] = useState(2);

  useEffect(() => {
    if (reduceMotion || total <= 2) return;
    let count = 2;
    const step = Math.max(1, Math.ceil(total / STEPS));
    const timer = setInterval(() => {
      count = Math.min(total, count + step);
      setShown(count);
      if (count >= total) clearInterval(timer);
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [total, reduceMotion]);

  if (total < 2) return null;
  const visible = reduceMotion || total <= 2 ? total : shown;
  const drawn = coordinates.slice(0, visible);
  return (
    <>
      {casing ? <Polyline coordinates={drawn} strokeColor={casing} strokeWidth={9} /> : null}
      <Polyline coordinates={drawn} strokeColor={color} strokeWidth={5} />
    </>
  );
}
