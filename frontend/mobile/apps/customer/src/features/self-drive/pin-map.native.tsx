// A map with one pin: where to take the vehicle back, or where the customer says they are.
import { COLOR_TOKENS } from "@vsolve/mobile-ui";
import { Platform, StyleSheet, View } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, PROVIDER_GOOGLE } from "react-native-maps";

export interface PinMapProps {
  latitude: number;
  longitude: number;
  /** The map's accessible name. */
  title: string;
}

/** A few streets around the pin. */
const DELTA = 0.008;

export function PinMap({ latitude, longitude, title }: PinMapProps) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return (
    <View className="h-40 w-full overflow-hidden rounded-card border border-line bg-surface-sunken">
      <MapView
        accessibilityLabel={title}
        provider={Platform.OS === "android" ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        region={{ latitude, longitude, latitudeDelta: DELTA, longitudeDelta: DELTA }}
        liteMode
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
      >
        <Marker coordinate={{ latitude, longitude }} pinColor={COLOR_TOKENS.action} />
      </MapView>
    </View>
  );
}
