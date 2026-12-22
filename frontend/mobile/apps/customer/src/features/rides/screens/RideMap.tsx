import { COLOR_TOKENS, PALETTE } from "@vsolve/mobile-ui";
import { LocateFixed } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";

import mapStyle from "../map-style.json";
import { decodePolyline, type LatLng } from "../polyline";
import type { Ride } from "../queries";
import { useReduceMotion } from "../use-reduce-motion";
import { CaptainMarker } from "./CaptainMarker";
import { PulseRings } from "./PulseRings";

// The preview's ink route on a white road edge (docs/rides-v3/DECISIONS.md V12).
export const ROUTE_INK = PALETTE.navy[800];
const ROUTE_EDGE = PALETTE.warm[0];
/** How long the camera takes to catch up with the captain after each position. */
const FOLLOW_MS = 1000;

/**
 * Pickup, drop and the route, plus the captain as a vehicle that glides between positions (the
 * server's last fresh ping, checked every 3 s). The camera follows the captain, until the rider
 * pans the map: then it stays where they put it, and a button brings the following back.
 */
export function RideMap({ ride }: { ride: Ride }) {
  const mapRef = useRef<MapView>(null);
  const reduceMotion = useReduceMotion();
  const pickup = { latitude: Number(ride.pickup.latitude), longitude: Number(ride.pickup.longitude) };
  // A rental has no destination (Taxi brief D10): no drop pin.
  const drop =
    ride.drop.latitude !== null && ride.drop.longitude !== null
      ? { latitude: Number(ride.drop.latitude), longitude: Number(ride.drop.longitude) }
      : null;
  const route = useMemo(() => decodePolyline(ride.route_polyline), [ride.route_polyline]);
  const position = ride.captain?.position ?? null;
  const captain: LatLng | null = position ? { latitude: position.latitude, longitude: position.longitude } : null;
  const [mapReady, setMapReady] = useState(false);
  const [following, setFollowing] = useState(true);
  // On the way to the pickup the camera keeps captain and pickup in view; in the trip it stays on the captain.
  const inTrip = ride.state === "IN_TRIP" || ride.state === "RETURNING";

  useEffect(() => {
    if (!mapReady) return;
    if (captain === null) {
      mapRef.current?.fitToCoordinates([pickup, ...(drop ? [drop] : [])], {
        edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
        animated: !reduceMotion,
      });
    } else if (following) {
      if (inTrip) mapRef.current?.animateCamera({ center: captain }, { duration: reduceMotion ? 0 : FOLLOW_MS });
      else {
        mapRef.current?.fitToCoordinates([pickup, captain], {
          edgePadding: { top: 60, right: 60, bottom: 60, left: 60 },
          animated: !reduceMotion,
        });
      }
    }
    // Pickup and drop do not move; the camera reacts to the captain, to following and to the stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, ride.id, captain?.latitude, captain?.longitude, following, inTrip, reduceMotion]);

  return (
    <View style={{ flex: 1 }}>
      <MapView
        ref={mapRef}
        style={{ flex: 1 }}
        onMapReady={() => setMapReady(true)}
        onPanDrag={() => setFollowing(false)}
        // Pinch and rotate do not pan: any move that came from the rider's hand also stops following.
        onRegionChangeComplete={(_, details) => {
          if (details?.isGesture) setFollowing(false);
        }}
        userInterfaceStyle="light"
        customMapStyle={mapStyle}
        initialRegion={{ ...pickup, latitudeDelta: 0.04, longitudeDelta: 0.04 }}
      >
        {captain === null && ride.state === "SEARCHING" ? <PulseRings center={pickup} reduceMotion={reduceMotion} /> : null}
        <Marker coordinate={pickup} title="Pickup" pinColor={COLOR_TOKENS.success} />
        {drop ? <Marker coordinate={drop} title="Drop" pinColor={COLOR_TOKENS.action} /> : null}
        {route.length > 1 ? <Polyline coordinates={route} strokeColor={ROUTE_EDGE} strokeWidth={9} /> : null}
        {route.length > 1 ? <Polyline coordinates={route} strokeColor={ROUTE_INK} strokeWidth={5} /> : null}
        {position ? <CaptainMarker position={position} vehicleType={ride.vehicle_type} reduceMotion={reduceMotion} /> : null}
      </MapView>
      {captain && !following ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Follow your captain"
          onPress={() => setFollowing(true)}
          className="absolute bottom-3 right-3 h-11 w-11 items-center justify-center rounded-full bg-surface shadow-lg active:bg-surface-hover"
        >
          <LocateFixed size={22} color={COLOR_TOKENS.actionSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}
