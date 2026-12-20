import { COLOR_TOKENS } from "@vsolve/mobile-ui";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { AnimatedRegion, Marker, type MapMarkerProps } from "react-native-maps";
import Svg, { Circle, Rect } from "react-native-svg";

const NAVY = COLOR_TOKENS.text;
const SIGNAL = COLOR_TOKENS.action;
const WHITE = COLOR_TOKENS.white;

// The library types the animated marker without children and its timing config with a `toValue` it
// then replaces with each coordinate; both work as used here.
const AnimatedMarker = Marker.Animated as unknown as ComponentType<
  Omit<MapMarkerProps, "coordinate"> & { coordinate: AnimatedRegion; children?: ReactNode }
>;

/** How long one glide takes: a little under the 3 s between checks, so it arrives as the next one comes. */
export const GLIDE_MS = 2800;

type Shape = "bike" | "auto" | "car";

function shapeOf(vehicleType: string): Shape {
  if (vehicleType === "BIKE") return "bike";
  if (vehicleType === "AUTO") return "auto";
  return "car";
}

/** The vehicle seen from above, nose up. The map turns it to the captain's heading. */
function TopDown({ shape, size }: { shape: Shape; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Circle cx={20} cy={20} r={19} fill={WHITE} opacity={0.9} />
      {shape === "bike" ? (
        <>
          <Rect x={17.5} y={6} width={5} height={28} rx={2.5} fill={NAVY} />
          <Rect x={11} y={11} width={18} height={3} rx={1.5} fill={NAVY} />
          <Circle cx={20} cy={22} r={4} fill={SIGNAL} />
        </>
      ) : shape === "auto" ? (
        <>
          <Rect x={18} y={4} width={4} height={7} rx={2} fill={NAVY} />
          <Rect x={11} y={9} width={18} height={25} rx={6} fill={NAVY} />
          <Rect x={13.5} y={17} width={13} height={13} rx={3} fill={SIGNAL} />
        </>
      ) : (
        <>
          <Rect x={11} y={4} width={18} height={32} rx={7} fill={NAVY} />
          <Rect x={13.5} y={9} width={13} height={6} rx={2} fill={WHITE} />
          <Rect x={13.5} y={17} width={13} height={10} rx={3} fill={SIGNAL} />
          <Rect x={13.5} y={29} width={13} height={4} rx={1.5} fill={WHITE} />
        </>
      )}
    </Svg>
  );
}

/**
 * The captain on the map: a bike, auto or car, not a pin. It glides to each new position instead of
 * jumping, and turns to the captain's heading (kept from the last ping that had one).
 */
export function CaptainMarker({
  position,
  vehicleType,
  reduceMotion,
}: {
  position: { latitude: number; longitude: number; heading: number | null };
  vehicleType: string;
  reduceMotion: boolean;
}) {
  const [region] = useState(
    () => new AnimatedRegion({ latitude: position.latitude, longitude: position.longitude, latitudeDelta: 0, longitudeDelta: 0 }),
  );
  // A ping with no heading (standing still, say) keeps the way the vehicle was already facing.
  const [heading, setHeading] = useState(position.heading ?? 0);
  if (position.heading !== null && position.heading !== heading) setHeading(position.heading);
  // The icon is drawn once into the marker; after that the map need not look at it again.
  const [drawing, setDrawing] = useState(true);

  useEffect(() => {
    const next = { latitude: position.latitude, longitude: position.longitude, latitudeDelta: 0, longitudeDelta: 0 };
    if (reduceMotion) region.setValue(next);
    else region.timing({ ...next, toValue: 0, duration: GLIDE_MS, useNativeDriver: false }).start();
  }, [position.latitude, position.longitude, reduceMotion, region]);

  useEffect(() => {
    const timer = setTimeout(() => setDrawing(false), 500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <AnimatedMarker
      coordinate={region}
      rotation={heading}
      flat
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={drawing}
      title="Your captain"
    >
      <TopDown shape={shapeOf(vehicleType)} size={40} />
    </AnimatedMarker>
  );
}
