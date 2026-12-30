import { COLOR_TOKENS, PALETTE } from "@vsolve/mobile-ui";
import type { ComponentProps, ReactNode, Ref } from "react";
import MapView, { Marker, Polyline } from "react-native-maps";

import mapStyle from "@/features/rides/map-style.json";
import type { LatLng } from "@/features/rides/polyline";

export const ROUTE_INK = PALETTE.navy[800];
export const ROUTE_EDGE = PALETTE.warm[0];

type LiveMapProps = Pick<ComponentProps<typeof MapView>, "onMapReady" | "onPanDrag" | "onRegionChangeComplete" | "initialRegion"> & {
  mapRef: Ref<MapView>;
  start: LatLng;
  end: LatLng | null;
  route: LatLng[];
  pulse?: ReactNode;
  children?: ReactNode;
};

/** Each service keeps control of the camera, the route and when a captain is visible. */
export function LiveMap({ mapRef, start, end, route, pulse, children, ...events }: LiveMapProps) {
  return (
    <MapView
      {...events}
      ref={mapRef}
      style={{ flex: 1 }}
      userInterfaceStyle="light"
      customMapStyle={mapStyle}
    >
      {pulse}
      {route.length > 1 ? <Polyline coordinates={route} strokeColor={ROUTE_EDGE} strokeWidth={9} /> : null}
      {route.length > 1 ? <Polyline coordinates={route} strokeColor={ROUTE_INK} strokeWidth={5} /> : null}
      <Marker coordinate={start} title="Pickup" pinColor={COLOR_TOKENS.success} />
      {end ? <Marker coordinate={end} title="Drop" pinColor={COLOR_TOKENS.action} /> : null}
      {children}
    </MapView>
  );
}
