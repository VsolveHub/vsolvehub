import { COLOR_TOKENS, PALETTE, Text } from "@vsolve/mobile-ui";
import { MapPin } from "lucide-react-native";
import { View } from "react-native";
import MapView from "react-native-maps";
import Svg, { Path, Rect } from "react-native-svg";

import mapStyle from "@/features/rides/map-style.json";
import { isInAppMapAvailable } from "@/features/work/route";

/** The drawn streets shown when the place has no pin, or this phone cannot draw a map. */
function Streets() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 360 142" preserveAspectRatio="xMidYMid slice">
      <Rect width={360} height={142} fill={PALETTE.warm[100]} />
      <Path d="M0 36L60 10L82 55L0 87ZM238 110l39-15 19 47h-50Z" fill={COLOR_TOKENS.successSurface} />
      <Path d="M330-20Q273 40 341 63T373 160H395V-20Z" fill={PALETTE.navy[100]} />
      <Path
        d="M-20 40L380-90M-20 90L380-40M-20 190L380 60M-20 240L380 110M20-20L110 170M110-20L200 170M200-20L290 170M290-20L380 170"
        fill="none"
        stroke={PALETTE.warm[0]}
        strokeWidth={3.5}
      />
      <Path
        d="M-10 129Q92 91 133 95T371 20M49-30L124 170M175 150Q212 73 284-3"
        fill="none"
        stroke={PALETTE.warm[0]}
        strokeWidth={9}
      />
      <Path d="M-10 129Q92 91 133 95T371 20" fill="none" stroke={PALETTE.signal[200]} strokeWidth={5} />
    </Svg>
  );
}

function place(value: string | number | null | undefined): number | null {
  const number = value === null || value === undefined || value === "" ? Number.NaN : Number(value);
  return Number.isFinite(number) ? number : null;
}

/** A still map with one pin and the name of the area. It cannot be panned, so nothing is moved by mistake. */
export function PlaceMap({
  name,
  latitude,
  longitude,
}: {
  name: string;
  latitude?: string | number | null;
  longitude?: string | number | null;
}) {
  const lat = place(latitude);
  const lng = place(longitude);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      pointerEvents="none"
      className="h-[136px] items-center justify-center overflow-hidden rounded-[14px] bg-surface-sunken"
    >
      <View className="absolute inset-0">
        {lat !== null && lng !== null && isInAppMapAvailable() ? (
          <MapView
            key={`${lat},${lng}`}
            style={{ flex: 1 }}
            initialRegion={{ latitude: lat, longitude: lng, latitudeDelta: 0.012, longitudeDelta: 0.012 }}
            scrollEnabled={false}
            zoomEnabled={false}
            rotateEnabled={false}
            pitchEnabled={false}
            toolbarEnabled={false}
            userInterfaceStyle="light"
            customMapStyle={mapStyle}
          />
        ) : (
          <Streets />
        )}
      </View>
      <View className="size-11 items-center justify-center rounded-full border-[3px] border-surface bg-navy-700">
        <MapPin size={21} strokeWidth={1.85} color={COLOR_TOKENS.textInverse} />
      </View>
      {name ? (
        <View className="absolute bottom-2 max-w-[90%] rounded-lg bg-surface px-2.5 py-1">
          <Text className="text-center text-xs font-bold text-text">{name}</Text>
        </View>
      ) : null}
    </View>
  );
}
