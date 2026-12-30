import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { ArrowRight, MapPinOff } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { TAB_ART, VEHICLE_ART } from "@/features/rides/art";
import { Banner, pickup } from "@/features/pickup-drop";

import { Nothing } from "./kit";

function Choice({
  title,
  detail,
  art,
  main = false,
  onPress,
}: {
  title: string;
  detail: string;
  art: number;
  main?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${detail}`}
      onPress={onPress}
      className={cn(
        pickup.card,
        "min-h-40 flex-row items-center overflow-hidden p-5 active:opacity-90",
      )}
    >
      <View className="w-1/2">
        <Text className="text-lg font-bold text-text">{title}</Text>
        <Text className="mt-1 text-sm font-medium text-text-secondary">{detail}</Text>
        <View className={cn("mt-3 size-9 items-center justify-center rounded-xl", main ? "bg-action" : "bg-navy-700")}>
          <ArrowRight size={20} strokeWidth={1.85} color={main ? COLOR_TOKENS.actionText : COLOR_TOKENS.textInverse} />
        </View>
      </View>
      <Image source={art} accessible={false} contentFit="contain" style={{ width: "54%", aspectRatio: 1.15 }} />
    </Pressable>
  );
}

/** C1. What the Rental tab opens with, once self-drive is open to this customer. */
export function RentalChooser({
  withDriver,
  selfDrive,
  onWithDriver,
  onSelfDrive,
}: {
  /** Whether each one runs here. */
  withDriver: boolean;
  selfDrive: boolean;
  onWithDriver: () => void;
  onSelfDrive: () => void;
}) {
  if (!withDriver && !selfDrive) return <Nothing icon={MapPinOff} title="Rentals aren’t available here." />;
  return (
    <View>
      <Banner kind="rental" />
      <View className="-mt-8 gap-3.5 px-4 pb-6">
        {withDriver ? (
          <Choice title="With driver" detail="By the hour, with a captain" art={TAB_ART.RENTAL} onPress={onWithDriver} />
        ) : null}
        {selfDrive ? (
          <Choice main title="Self-drive" detail="Cars, bikes and scooters by the day" art={VEHICLE_ART.SUV} onPress={onSelfDrive} />
        ) : null}
      </View>
    </View>
  );
}
