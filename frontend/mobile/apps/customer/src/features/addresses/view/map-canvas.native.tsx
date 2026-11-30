// Ported from frontend/packages/ui/src/location-picker/location-picker.tsx (MapCanvas)
import { COLOR_TOKENS } from "@vsolve/mobile-ui";
import { useEffect, useRef, type ComponentRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import MapView, { PROVIDER_DEFAULT, PROVIDER_GOOGLE, type Region } from "react-native-maps";
import Svg, { Circle, Path } from "react-native-svg";

/**
 * The map with a fixed centre pin: the person moves the map under the pin, as on the website.
 *
 * Reports every settle; the picker decides whether it counts. Moves only when the picker asks,
 * through `target`. Google maps on Android (the key is baked into the build), Apple Maps on iOS.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

export interface MapCanvasProps {
  /** An existing pin to open on, or null for the city view. */
  start: LatLng | null;
  /** Where to move to. `seq` makes a repeat of the same place a new request. */
  target: (LatLng & { seq: number }) | null;
  /** The person started dragging: from now on a settle is their answer. */
  onDragStart: () => void;
  onSettle: (point: LatLng) => void;
  /** A finger is on the map, so a scrolling parent should stand still. */
  onTouchingChange?: (touching: boolean) => void;
}

/** The opening view when there is no pin. A camera position, never an answer. */
export const CITY_VIEW: LatLng = { lat: 17.385, lng: 78.4867 };
/** The web's zoom 11 (city) and zoom 17 (a door), as the span of a 16rem-tall map. */
const CITY_DELTA = 0.18;
const PIN_DELTA = 0.003;

export function MapCanvas({ start, target, onDragStart, onSettle, onTouchingChange }: MapCanvasProps) {
  const mapRef = useRef<ComponentRef<typeof MapView>>(null);
  const region = useRef<Region | null>(null);

  // Pan to what the picker asked for, zooming in only if the map is further out than a door.
  useEffect(() => {
    if (target === null) return;
    const current = region.current;
    const delta = current === null ? PIN_DELTA : Math.min(current.latitudeDelta, PIN_DELTA);
    mapRef.current?.animateToRegion(
      { latitude: target.lat, longitude: target.lng, latitudeDelta: delta, longitudeDelta: delta },
      400,
    );
  }, [target]);

  const opening = start ?? CITY_VIEW;
  const openingDelta = start === null ? CITY_DELTA : PIN_DELTA;

  return (
    <View
      className="relative h-64 overflow-hidden rounded-card border border-line bg-surface-sunken"
      onTouchStart={() => onTouchingChange?.(true)}
      onTouchEnd={() => onTouchingChange?.(false)}
      onTouchCancel={() => onTouchingChange?.(false)}
    >
      <MapView
        ref={mapRef}
        accessibilityLabel="Map. Drag it so the pin sits on the door."
        provider={Platform.OS === "android" ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        initialRegion={{
          latitude: opening.lat,
          longitude: opening.lng,
          latitudeDelta: openingDelta,
          longitudeDelta: openingDelta,
        }}
        loadingEnabled
        loadingBackgroundColor={COLOR_TOKENS.surfaceSunken}
        loadingIndicatorColor={COLOR_TOKENS.action}
        zoomControlEnabled
        showsCompass={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        pitchEnabled={false}
        rotateEnabled={false}
        onPanDrag={onDragStart}
        onRegionChangeComplete={(next) => {
          region.current = next;
          onSettle({ lat: next.latitude, lng: next.longitude });
        }}
      />
      {/* The tip of the pin sits on the map's centre, which is the coordinate sent. */}
      <View pointerEvents="none" style={styles.pin}>
        <Svg width={32} height={40} viewBox="0 0 24 32">
          <Path d="M12 31s10-9.2 10-18A10 10 0 0 0 2 13c0 8.8 10 18 10 18Z" fill={COLOR_TOKENS.actionStrong} stroke="white" strokeWidth={1.5} />
          <Circle cx={12} cy={13} r={3.6} fill="white" />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pin: {
    position: "absolute",
    left: "50%",
    top: "50%",
    marginLeft: -16,
    marginTop: -40,
  },
});
