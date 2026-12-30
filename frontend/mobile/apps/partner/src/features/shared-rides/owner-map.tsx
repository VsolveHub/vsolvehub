// The map across the top of D18 and D20: the route, its two ends and the car.
import { COLOR_TOKENS, PALETTE, Sheet, Text, cn, useT } from "@vsolve/mobile-ui";
import { Expand, ExternalLink, Navigation } from "lucide-react-native";
import { useMemo } from "react";
import { Linking, Pressable, View, useWindowDimensions } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import Svg, { Path, Rect } from "react-native-svg";

import mapStyle from "@/features/rides/map-style.json";
import { decodePolyline, routeRegion, type LatLng } from "@/features/rides/polyline";
import { isInAppMapAvailable } from "@/features/work/route";

import { Outline, Path as RoutePath, type PathStop } from "./kit";

/** A trip to draw: its road, its places in order, and the car when somebody else is driving it. */
export interface MapRoute {
  polyline: string;
  stops: readonly LatLng[];
  position?: { latitude: string | number; longitude: string | number } | null;
}

export const directionsTo = (stop: { latitude: number; longitude: number }) =>
  `https://www.google.com/maps/dir/?api=1&destination=${stop.latitude},${stop.longitude}`;

/** A place on the route: its name on a dark label over its dot. */
function Pin({ at, label, drop = false }: { at: LatLng; label: string; drop?: boolean }) {
  return (
    <Marker coordinate={at} anchor={{ x: 0.5, y: 0.8 }} tracksViewChanges={false}>
      <View className="items-center gap-1.5">
        <View className="min-w-[66px] items-center rounded-[9px] bg-navy-900 px-2.5 py-1">
          <Text className="text-xs font-bold text-white">{label}</Text>
        </View>
        <View className={cn("size-[22px] rounded-full border-4 border-white", drop ? "bg-action" : "bg-success")} />
      </View>
    </Marker>
  );
}

/** Degrees from north, from the car towards the road ahead of it. */
export function heading(car: LatLng, route: readonly LatLng[]): number {
  const squeeze = Math.cos((car.latitude * Math.PI) / 180);
  const away = (point: LatLng) => Math.hypot(point.latitude - car.latitude, (point.longitude - car.longitude) * squeeze);
  let near = 0;
  route.forEach((point, at) => {
    if (away(point) < away(route[near]!)) near = at;
  });
  const from = route[Math.min(near, route.length - 2)];
  const to = route[Math.min(near, route.length - 2) + 1];
  if (!from || !to) return 0;
  const east = (to.longitude - from.longitude) * squeeze;
  return ((Math.atan2(east, to.latitude - from.latitude) * 180) / Math.PI + 360) % 360;
}

/** The car from above, its front up. */
function TopCar() {
  return (
    <Svg width={28} height={44} viewBox="-14 -22 28 44">
      <Rect x={-10} y={-18} width={20} height={36} rx={8} fill={PALETTE.navy[700]} stroke={PALETTE.warm[0]} strokeWidth={4} />
      <Rect x={-10} y={-18} width={20} height={36} rx={7} fill={PALETTE.navy[700]} />
      <Path d="M-8 -11Q0 -15 8 -11L6 -5H-6ZM-6 8H6L8 12H-8Z" fill={PALETTE.navy[100]} />
      <Path d="M-7 -15h4m6 0h4" stroke={PALETTE.signal[300]} strokeWidth={3} />
    </Svg>
  );
}

export function OwnerMap({
  ride,
  label,
  onExpand,
  me = false,
  short = false,
}: {
  ride: MapRoute;
  /** "6 min away", on the map's lower left. */
  label: string | null;
  /** The expand button, to the whole route. Without it there is none. */
  onExpand?: () => void;
  /** This phone's own place, for the one who is driving. */
  me?: boolean;
  /** Above a card and not under it. */
  short?: boolean;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const route = useMemo(() => decodePolyline(ride.polyline), [ride.polyline]);
  const start = ride.stops[0];
  const end = ride.stops[ride.stops.length - 1];
  const points = route.length ? route : ride.stops.map(({ latitude, longitude }) => ({ latitude, longitude }));
  const car = ride.position ? { latitude: Number(ride.position.latitude), longitude: Number(ride.position.longitude) } : null;
  return (
    <View style={{ height: short ? Math.min(260, width * 0.52) : Math.min(330, Math.max(248, width * 0.71)) }} className="bg-info-surface">
      {points.length && isInAppMapAvailable() ? (
        <MapView
          style={{ flex: 1 }}
          initialRegion={routeRegion(points) ?? undefined}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          showsUserLocation={me}
          showsMyLocationButton={false}
          userInterfaceStyle="light"
          customMapStyle={mapStyle}
        >
          {route.length > 1 ? <Polyline coordinates={route} strokeColor={PALETTE.navy[700]} strokeWidth={5} /> : null}
          {start ? <Pin at={start} label={t("owner.text.112")} /> : null}
          {end ? <Pin drop at={end} label={t("owner.v3.dropPin")} /> : null}
          {car ? (
            <Marker coordinate={car} anchor={{ x: 0.5, y: 0.5 }} flat rotation={heading(car, points)} tracksViewChanges={false}>
              <TopCar />
            </Marker>
          ) : null}
        </MapView>
      ) : null}
      {label ? (
        <View className={cn("absolute left-4 flex-row items-center gap-[7px] rounded-full bg-surface px-3.5 py-2 shadow-sm", short ? "bottom-4" : "bottom-[49px]")}>
          <Navigation size={17} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
          <Text className="text-sm font-bold text-text">{label}</Text>
        </View>
      ) : null}
      {onExpand ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("owner.route.overview")}
          onPress={onExpand}
          className={cn("absolute right-4 size-11 items-center justify-center rounded-full bg-surface shadow-sm active:opacity-70", short ? "bottom-4" : "bottom-[49px]")}
        >
          <Expand size={21} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The whole route, and the way to the next stop in Google Maps. */
export function RouteSheet({
  ride,
  stops,
  to,
  open,
  onClose,
}: {
  ride: MapRoute;
  stops: readonly PathStop[];
  to: { latitude: number; longitude: number };
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  if (!open) return null;
  return (
    <Sheet open onOpenChange={(next) => !next && onClose()} title={t("owner.route.overview")}>
      <View className="gap-4 pb-3">
        <View className="overflow-hidden rounded-[18px]">
          <OwnerMap ride={ride} label={t("owner.text.106")} />
        </View>
        <RoutePath stops={stops} />
        <Outline icon={ExternalLink} label={t("owner.route.google")} onPress={() => void Linking.openURL(directionsTo(to))} />
      </View>
    </Sheet>
  );
}
