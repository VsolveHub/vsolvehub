import { useMemo } from "react";
import { View } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";

import mapStyle from "../map-style.json";
import { decodePolyline, routeRegion } from "../polyline";
import { ROUTE_BLUE } from "./RideMap";

/**
 * A small map of a past trip's route, for a list row. Android draws it as a static image
 * (`liteMode`), so a long list stays light; it cannot be panned and a tap goes to the row.
 */
export function RouteThumb({ polyline, height = 96 }: { polyline: string; height?: number }) {
  const route = useMemo(() => decodePolyline(polyline), [polyline]);
  const region = routeRegion(route);
  if (region === null || route.length < 2) return null;
  const start = route[0];
  const end = route[route.length - 1];
  return (
    <View pointerEvents="none" style={{ height }} className="overflow-hidden rounded-xl bg-surface-sunken">
      <MapView
        liteMode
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
        <Marker coordinate={start} pinColor="green" />
        <Marker coordinate={end} pinColor="red" />
        <Polyline coordinates={route} strokeColor={ROUTE_BLUE} strokeWidth={3} />
      </MapView>
    </View>
  );
}
