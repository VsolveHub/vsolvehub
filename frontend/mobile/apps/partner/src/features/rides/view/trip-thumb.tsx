import { COLOR_TOKENS } from "@vsolve/mobile-ui";
import { useMemo } from "react";
import { View } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";

import { decodePolyline } from "@/features/work/route";

import mapStyle from "../map-style.json";

/** A map region that frames the route with some room around it. */
function regionFor(route: { latitude: number; longitude: number }[]) {
  const lats = route.map((point) => point.latitude);
  const lngs = route.map((point) => point.longitude);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * 1.5, 0.01),
    longitudeDelta: Math.max((maxLng - minLng) * 1.5, 0.01),
  };
}

/**
 * A small map of a trip's route for a list row. Android draws it as a static image (`liteMode`),
 * so a long list stays light; it cannot be panned.
 */
export function TripThumb({ polyline, height = 88 }: { polyline: string; height?: number }) {
  const route = useMemo(() => decodePolyline(polyline), [polyline]);
  if (route.length < 2) return null;
  const start = route[0]!;
  const end = route[route.length - 1]!;
  return (
    <View pointerEvents="none" style={{ height }} className="overflow-hidden rounded-xl bg-surface-sunken">
      <MapView
        liteMode
        style={{ flex: 1 }}
        initialRegion={regionFor(route)}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        userInterfaceStyle="light"
        customMapStyle={mapStyle}
      >
        <Marker coordinate={start} pinColor="green" />
        <Marker coordinate={end} pinColor="red" />
        <Polyline coordinates={route} strokeColor={COLOR_TOKENS.actionSecondary} strokeWidth={3} />
      </MapView>
    </View>
  );
}
