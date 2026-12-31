// Ported from frontend/apps/customer/features/self-drive/vehicle-card.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import {
  daysLabel,
  distanceLimit,
  extraCosts,
  rupees,
  vehiclePath,
  vehicleSpecs,
  whereabouts,
  type VehicleCard as Card,
} from "@vsolve/query/self-drive";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { ArrowRight, CarFront, Gauge, Heart, MapPin, Star, Truck, type LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { useSavedItems } from "@/features/rentals/use-saved-items";

import { IconDisk, Rule } from "./kit";

export function SaveButton({ id, title }: { id: string; title: string }) {
  const saved = useSavedItems("rental");
  const on = saved.isSaved(id);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={on ? `Remove ${title} from saved` : `Save ${title}`}
      accessibilityState={{ selected: on }}
      onPress={() => saved.toggle(id)}
      className="absolute right-3 top-3 size-11 items-center justify-center rounded-full bg-surface shadow-sm active:opacity-80"
    >
      <Heart size={22} strokeWidth={1.85} color={on ? COLOR_TOKENS.dangerText : COLOR_TOKENS.textLink} fill={on ? COLOR_TOKENS.dangerText : "none"} />
    </Pressable>
  );
}

/** The stars, or "New" until somebody has rated it. */
export function RatingTag({ rating, count }: { rating: number | null; count: number }) {
  if (rating) {
    return (
      <View
        accessible
        accessibilityLabel={`Rated ${rating.toFixed(1)} out of 5 by ${count}`}
        className="shrink-0 flex-row items-center gap-1 rounded-lg bg-info-surface px-2 py-1"
      >
        <Star size={13} strokeWidth={1.85} color={COLOR_TOKENS.infoText} fill={COLOR_TOKENS.infoText} />
        <Text className="text-xs font-bold text-info-text">{`${rating.toFixed(1)} (${count})`}</Text>
      </View>
    );
  }
  return (
    <View className="shrink-0 rounded-lg bg-info-surface px-2 py-1">
      <Text className="text-xs font-bold text-info-text">New</Text>
    </View>
  );
}

function Fact({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <View className="min-w-0 shrink flex-row items-center gap-1.5">
      <Icon size={17} strokeWidth={1.85} color={COLOR_TOKENS.textSecondary} />
      <Text className="shrink text-sm text-text-secondary">{label}</Text>
    </View>
  );
}

export function VehicleCard({ vehicle, days }: { vehicle: Card; days: number }) {
  const router = useRouter();
  const cover = resolveImageUrl(vehicle.cover_url);
  const open = () => router.push(vehiclePath(vehicle.id) as never);
  return (
    <View className="overflow-hidden rounded-[20px] border border-line bg-surface">
      <View>
        <Pressable accessible={false} onPress={open} className="aspect-[1.78] w-full items-center justify-center bg-surface-sunken">
          {cover ? (
            <Image source={{ uri: cover }} style={{ width: "100%", height: "100%" }} contentFit="cover" transition={150} />
          ) : (
            <IconDisk icon={CarFront} />
          )}
        </Pressable>
        {vehicle.delivery_available ? (
          <View pointerEvents="none" className="absolute left-3 top-3 flex-row items-center gap-1.5 rounded-lg bg-surface px-2.5 py-1.5">
            <Truck size={17} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
            <Text className="text-xs font-bold text-text-link">Delivery</Text>
          </View>
        ) : null}
        <SaveButton id={vehicle.id} title={vehicle.title} />
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${vehicle.title}, ${vehicleSpecs(vehicle)}, ${rupees(vehicle.rent_paise)} for ${daysLabel(days)}`}
        onPress={open}
        className="gap-2.5 p-4 active:bg-surface-hover"
      >
        <View className="flex-row items-center justify-between gap-2.5">
          <Text className="min-w-0 flex-1 text-lg font-bold text-text">{vehicle.title}</Text>
          <RatingTag rating={vehicle.rating} count={vehicle.rating_count} />
        </View>
        <Text className="text-sm font-medium text-text-secondary">{vehicleSpecs(vehicle)}</Text>
        <View className="flex-row flex-wrap gap-x-4 gap-y-1">
          <Fact icon={MapPin} label={whereabouts(vehicle)} />
          <Fact icon={Gauge} label={distanceLimit(vehicle.km_limit_per_day)} />
        </View>
        <Rule />
        <View className="flex-row items-center justify-between gap-3">
          <Quote vehicle={vehicle} days={days} />
          <View className="size-10 shrink-0 items-center justify-center rounded-full bg-info-surface">
            <ArrowRight size={20} strokeWidth={1.85} color={COLOR_TOKENS.infoText} />
          </View>
        </View>
      </Pressable>
    </View>
  );
}

/** "₹5,000 / 2 days", and the fee and deposit under it. */
export function Quote({
  vehicle,
  days,
  deposit,
}: {
  vehicle: Pick<Card, "rent_paise" | "platform_fee_paise" | "deposit_paise">;
  days: number;
  deposit?: string;
}) {
  return (
    <View className="min-w-0 flex-1">
      <Text className="text-xl font-extrabold text-text">
        {rupees(vehicle.rent_paise)}
        <Text className="text-xs font-semibold text-text">{` / ${daysLabel(days)}`}</Text>
      </Text>
      <Text className="mt-0.5 text-xs text-text-secondary">{extraCosts(vehicle, deposit)}</Text>
    </View>
  );
}
