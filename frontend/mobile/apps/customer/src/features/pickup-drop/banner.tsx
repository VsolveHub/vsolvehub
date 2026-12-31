// The preview's landscape banners. The art is the preview's own drawing, exported to SVG files.
import { Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { View, useWindowDimensions } from "react-native";

const BANNERS = {
  rides: { title: "City rides", detail: "Ride now or schedule ahead", art: require("../../../assets/pickup-drop/banner-rides.svg") as number },
  parcel: { title: "Parcel delivery", detail: "Send or receive locally", art: require("../../../assets/pickup-drop/banner-parcel.svg") as number },
  outstation: { title: "City to city", detail: "Shared seats or a private cab", art: require("../../../assets/pickup-drop/banner-outstation.svg") as number },
  rental: { title: "Vehicle rentals", detail: "Choose how you travel", art: require("../../../assets/pickup-drop/banner-rental.svg") as number },
  selfDrive: { title: "Self-drive rentals", detail: "Cars, bikes & scooters", art: require("../../../assets/pickup-drop/banner-self-drive.svg") as number },
  withDriver: { title: "With driver", detail: "Rent a cab by the hour", art: require("../../../assets/pickup-drop/banner-with-driver.svg") as number },
} as const;

export type BannerKind = keyof typeof BANNERS;

const FILL = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 } as const;

/** Whatever follows overlaps its lower edge (`-mt-8`), as in the preview. */
export function Banner({ kind }: { kind: BannerKind }) {
  const { width } = useWindowDimensions();
  const { title, detail, art } = BANNERS[kind];
  // A minimum, not a fixed height, so large text is never cut off.
  const minHeight = Math.min(150, Math.max(112, width * 0.335));
  return (
    <View style={{ minHeight }} className="justify-center overflow-hidden bg-signal-50 px-5 pb-9 pt-3">
      <Image source={art} accessible={false} contentFit="cover" style={FILL} />
      <Text accessibilityRole="header" className="text-2xl font-extrabold text-text">
        {title}
      </Text>
      <Text className="mt-0.5 text-sm font-semibold text-text-secondary">{detail}</Text>
    </View>
  );
}
