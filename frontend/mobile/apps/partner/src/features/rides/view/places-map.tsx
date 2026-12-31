import { PALETTE } from "@vsolve/mobile-ui";
import { MapPin } from "lucide-react-native";
import { useMemo } from "react";
import { View } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";

import { isInAppMapAvailable } from "@/features/work/route";

import mapStyle from "../map-style.json";
import { routeRegion, type LatLng } from "../polyline";

type Point = { latitude: string | number | null; longitude: string | number | null };

function toLatLng(point: Point | null | undefined): LatLng | null {
  if (!point || point.latitude == null || point.longitude == null) return null;
  const latitude = Number(point.latitude);
  const longitude = Number(point.longitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

/** The pickup's green ring. */
export function PickupMark() {
  return <View className="h-5 w-5 rounded-full border-4 border-success bg-surface shadow-sm" />;
}

/** The drop's orange square. */
export function DropMark() {
  return <View className="h-5 w-5 rounded-md border-2 border-white bg-action shadow-sm" />;
}

/**
 * A still map of the pickup and the drop (a rental has no drop), with the route when there is one:
 * the offer's map. It cannot be panned, so a tap never lands on it by mistake.
 */
export function PlacesMap({ pickup, drop, route = [] }: { pickup: Point; drop?: Point | null; route?: LatLng[] }) {
  const start = toLatLng(pickup);
  const end = toLatLng(drop);
  const region = useMemo(() => {
    const points = [start, end, ...route].filter((point): point is LatLng => point !== null);
    return points.length > 0 ? routeRegion(points) : null;
    // The points only change with a new trip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start?.latitude, start?.longitude, end?.latitude, end?.longitude, route]);
  // No place to show, or a build that cannot draw maps (a browser; Android without the Maps key).
  if (!start || !region || !isInAppMapAvailable()) {
    return (
      <View className="flex-1 items-center justify-center bg-info-surface">
        <MapPin size={56} strokeWidth={1.25} color={PALETTE.navy[700]} />
      </View>
    );
  }
  return (
    <View pointerEvents="none" className="flex-1 bg-surface-sunken" accessibilityElementsHidden>
      <MapView
        style={{ flex: 1 }}
        initialRegion={region}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        userInterfaceStyle="light"
        customMapStyle={mapStyle}
      >
        {route.length > 1 ? <Polyline coordinates={route} strokeColor={PALETTE.navy[700]} strokeWidth={4} /> : null}
        <Marker coordinate={start} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <PickupMark />
        </Marker>
        {end ? (
          <Marker coordinate={end} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
            <DropMark />
          </Marker>
        ) : null}
      </MapView>
    </View>
  );
}
