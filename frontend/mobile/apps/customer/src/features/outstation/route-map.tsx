import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Expand, Navigation } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Linking, Pressable, View } from "react-native";
import type MapView from "react-native-maps";

import { LiveMap } from "@/features/pickup-drop/live-map";
import { BottomSheet as Sheet, MainButton } from "@/features/pickup-drop";
import { decodePolyline, type LatLng } from "@/features/rides/polyline";
import { CaptainMarker } from "@/features/rides/screens/CaptainMarker";
import { PulseRings } from "@/features/rides/screens/PulseRings";
import { useReduceMotion } from "@/features/rides/use-reduce-motion";

import { Path, type PathStop } from "./kit";
import { directionsUrl } from "./model";

const FOLLOW_MS = 1000;

export interface RouteMapProps {
  start: LatLng;
  end: LatLng;
  polyline: string;
  car?: (LatLng & { heading: number | null }) | null;
  carType?: string;
  /** What the pill on the map says: "6 min away". */
  label: string;
  /** Frame the car with the pickup, or stay on the car. */
  follow?: "pickup" | "car";
  /** Rings around the pickup while a captain is looked for. */
  searching?: boolean;
  /** The route in words, for the overview sheet. */
  stops: readonly PathStop[];
  children?: ReactNode;
}

/** The trip on a map across the top of the page: its route, both ends and the car. */
export function RouteMap({ start, end, polyline, car = null, carType = "CAB", label, follow = "pickup", searching = false, stops }: RouteMapProps) {
  const map = useRef<MapView>(null);
  const reduceMotion = useReduceMotion();
  const route = useMemo(() => decodePolyline(polyline), [polyline]);
  const [ready, setReady] = useState(false);
  const [held, setHeld] = useState(false);
  const [overview, setOverview] = useState(false);

  useEffect(() => {
    if (!ready || held) return;
    if (car && follow === "car") {
      map.current?.animateCamera({ center: car }, { duration: reduceMotion ? 0 : FOLLOW_MS });
      return;
    }
    const points = car ? [start, car] : route.length > 1 ? route : [start, end];
    map.current?.fitToCoordinates(points, {
      // Clear of the card that rises over the map's foot.
      edgePadding: { top: 44, right: 44, bottom: 84, left: 44 },
      animated: !reduceMotion,
    });
    // The ends do not move: the camera answers to the car, the route and what is followed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, held, car?.latitude, car?.longitude, follow, route, reduceMotion]);

  return (
    <View className="h-[300px]">
      <LiveMap
        mapRef={map}
        start={start}
        end={end}
        route={route}
        pulse={searching ? <PulseRings center={start} reduceMotion={reduceMotion} /> : null}
        onMapReady={() => setReady(true)}
        onPanDrag={() => setHeld(true)}
        initialRegion={{ ...start, latitudeDelta: 0.5, longitudeDelta: 0.5 }}
      >
        {car ? <CaptainMarker position={car} vehicleType={carType} reduceMotion={reduceMotion} /> : null}
      </LiveMap>
      <View className="absolute bottom-14 left-4 max-w-[72%] flex-row items-center gap-1.5 rounded-full bg-surface px-3.5 py-2 shadow-md">
        <Navigation size={16} color={COLOR_TOKENS.textLink} />
        <Text accessibilityLiveRegion="polite" className="shrink text-sm font-bold text-text">
          {label}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open route overview"
        onPress={() => {
          setHeld(false);
          setOverview(true);
        }}
        className="absolute bottom-14 right-4 size-11 items-center justify-center rounded-full bg-surface shadow-md active:bg-surface-hover"
      >
        <Expand size={20} color={COLOR_TOKENS.textLink} />
      </Pressable>
      <Sheet
        open={overview}
        onOpenChange={setOverview}
        title="Route overview"
        footer={
          <MainButton onPress={() => void Linking.openURL(directionsUrl(end, start))}>
            Open in Google Maps
          </MainButton>
        }
      >
        <View className="pb-3">
          <Path stops={stops} />
        </View>
      </Sheet>
    </View>
  );
}
