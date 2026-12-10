// Ported from frontend/packages/ui/src/location-picker/map-embed.tsx (mode "area")
import { COLOR_TOKENS } from "@vsolve/mobile-ui";
import { Platform, StyleSheet, View } from "react-native";
import MapView, { PROVIDER_DEFAULT, PROVIDER_GOOGLE } from "react-native-maps";

export interface AreaMapProps {
  /** The area's centre, as the server sends it (rounded to about a kilometre). */
  latitude: string;
  longitude: string;
  /** The map's accessible name, e.g. "Map of the area around Green Villa PG". */
  title: string;
}

/** About the website's zoom 14 in a 12rem-tall map. */
const AREA_DELTA = 0.02;

/**
 * A read-only map of the area around a stay. The server rounds the host's pin to about a
 * kilometre and the map carries no marker and cannot be dragged, so it never points at the
 * building. Google maps on Android, Apple Maps on iOS.
 *
 * Not yet checked on a phone or emulator: the browser preview cannot draw it.
 */
export function AreaMap({ latitude, longitude, title }: AreaMapProps) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (latitude === "" || longitude === "" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return (
    <View className="h-48 w-full overflow-hidden rounded-card border border-line bg-surface-sunken">
      <MapView
        accessibilityLabel={title}
        provider={Platform.OS === "android" ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        initialRegion={{ latitude: lat, longitude: lng, latitudeDelta: AREA_DELTA, longitudeDelta: AREA_DELTA }}
        loadingEnabled
        loadingBackgroundColor={COLOR_TOKENS.surfaceSunken}
        loadingIndicatorColor={COLOR_TOKENS.action}
        scrollEnabled={false}
        zoomEnabled={false}
        zoomControlEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        showsCompass={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
      />
    </View>
  );
}
