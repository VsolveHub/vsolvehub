import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Heart, MapPin, Wrench } from "lucide-react-native";
import { Pressable, useWindowDimensions, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { useIsDesktop } from "@/lib/responsive";
import { formatPaise, type RentalAsset } from "../model";
import { useSavedItems } from "../use-saved-items";

export interface RentalRowCardProps {
  asset: RentalAsset;
  isSelected?: boolean;
  onRentNow: (asset: RentalAsset) => void;
}

export function RentalRowCard({
  asset,
  isSelected = false,
  onRentNow,
}: RentalRowCardProps) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const { width } = useWindowDimensions();
  const saved = useSavedItems("rental");
  const isHearted = saved.isSaved(asset.id);

  const dailyPrice = formatPaise(asset.daily_rate_paise);
  const deposit = formatPaise(asset.deposit_paise);
  const imageUrl = resolveImageUrl(asset.media?.[0]?.url || asset.thumbnail_url);

  const partnerDisplay =
    asset.partner_name ||
    asset.partner?.company_name ||
    asset.partner?.full_name ||
    null;

  const handleOpenDetails = () => {
    router.push(`/rentals/${asset.slug || asset.id}` as never);
  };

  // Phone: the website's `sm:hidden` card, value for value (14/16 photo, 13.5/14 title, two
  // lines of description, the daily rate and Rent Now on one footer row).
  if (!isDesktop) {
    const wide400 = width >= 400;
    return (
      <Pressable
        accessibilityLabel={`View ${asset.title}`}
        onPress={handleOpenDetails}
        className={`gap-2.5 rounded-2xl border bg-white p-3 shadow-2xs active:opacity-95 ${
          isSelected ? "border-navy-900" : "border-line"
        }`}
      >
        <View className="flex-row items-start gap-2.5">
          <View
            className={`${wide400 ? "size-16" : "size-14"} shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-surface-sunken shadow-xs`}
          >
            {imageUrl ? (
              <View className="size-full bg-white p-1">
                <Image source={{ uri: imageUrl }} contentFit="contain" style={{ width: "100%", height: "100%" }} />
              </View>
            ) : (
              <Wrench size={24} color={COLOR_TOKENS.textSecondary} strokeWidth={1.6} />
            )}
          </View>

          <View className="min-w-0 flex-1">
            <View className="flex-row items-start justify-between gap-1.5">
              <Text
                numberOfLines={2}
                className={`min-w-0 flex-1 font-bold leading-snug text-navy-900 ${wide400 ? "text-sm" : "text-[13.5px]"}`}
              >
                {asset.title}
              </Text>
              <Pressable
                accessibilityLabel={isHearted ? "Remove saved item" : "Save item"}
                accessibilityState={{ selected: isHearted }}
                hitSlop={6}
                onPress={(e) => {
                  e.stopPropagation();
                  saved.toggle(asset.id);
                }}
                className={`size-8 shrink-0 items-center justify-center rounded-full border bg-surface ${
                  isHearted ? "border-action" : "border-line"
                }`}
              >
                <Heart
                  size={14}
                  color={isHearted ? COLOR_TOKENS.action : COLOR_TOKENS.textMuted}
                  fill={isHearted ? COLOR_TOKENS.action : "transparent"}
                />
              </Pressable>
            </View>

            {asset.description ? (
              <Text
                numberOfLines={2}
                className={`mt-1 leading-relaxed text-text-secondary ${wide400 ? "text-xs" : "text-[11.5px]"}`}
              >
                {asset.description}
              </Text>
            ) : asset.location_text ? (
              <Text numberOfLines={1} className="mt-1 text-[11.5px] text-text-secondary">
                {asset.location_text}
              </Text>
            ) : null}
          </View>
        </View>

        <View className="flex-row items-center justify-between gap-2 border-t border-line/50 pt-2">
          <View className="min-w-0">
            <Text className="text-[10px] font-medium leading-3 text-text-muted">Daily rate</Text>
            <Text numberOfLines={1} className="mt-0.5 text-[13px] font-extrabold text-navy-900">
              {dailyPrice}
              <Text className="text-[11px] font-medium text-text-secondary">/day</Text>
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Rent ${asset.title}`}
            onPress={(e) => {
              e.stopPropagation();
              onRentNow(asset);
            }}
            className="h-8 shrink-0 items-center justify-center rounded-lg bg-navy-900 px-3.5 shadow-xs active:bg-navy-800"
          >
            <Text className="text-xs font-bold text-white">Rent Now</Text>
          </Pressable>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityLabel={`View ${asset.title}`}
      onPress={handleOpenDetails}
      className={`flex-row items-center gap-4 rounded-2xl border p-4 shadow-2xs transition-colors active:opacity-95 ${
        isSelected
          ? "border-navy-900/60 bg-action-surface/40"
          : "border-warm-200 bg-white hover:border-line-strong"
      }`}
    >
      {/* Thumbnail */}
      {imageUrl ? (
        <View className="size-24 shrink-0 overflow-hidden rounded-xl border border-line bg-white p-2">
          <Image
            source={{ uri: imageUrl }}
            contentFit="contain"
            style={{ width: "100%", height: "100%" }}
          />
        </View>
      ) : (
        <View className="size-24 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-sunken">
          <Wrench size={24} color={COLOR_TOKENS.textMuted} />
        </View>
      )}

      {/* Middle Details */}
      <View className="min-w-0 flex-1 gap-1.5">
        <View className="flex-row items-center gap-2">
          <Text
            className="shrink text-base font-bold text-navy-900"
            numberOfLines={1}
          >
            {asset.title}
          </Text>
          <Pressable
            accessibilityLabel={
              isHearted ? "Remove from saved rentals" : "Save rental listing"
            }
            hitSlop={8}
            onPress={(e) => {
              e.stopPropagation();
              saved.toggle(asset.id);
            }}
            className={`size-7 shrink-0 items-center justify-center rounded-full border bg-surface active:scale-90 ${isHearted ? "border-action" : "border-line"
              }`}
          >
            <Heart
              size={13}
              color={isHearted ? COLOR_TOKENS.action : COLOR_TOKENS.textMuted}
              fill={isHearted ? COLOR_TOKENS.action : "transparent"}
            />
          </Pressable>
        </View>

        {partnerDisplay ? (
          <Text numberOfLines={1} className="text-xs text-text-secondary">
            Offered by{" "}
            <Text className="font-semibold text-navy-900">{partnerDisplay}</Text>
          </Text>
        ) : null}

        {asset.description ? (
          <Text numberOfLines={2} className="text-xs text-text-secondary leading-relaxed">
            {asset.description}
          </Text>
        ) : null}

        {asset.location_text ? (
          <View className="flex-row items-center gap-1 pt-0.5">
            <MapPin size={12} color={COLOR_TOKENS.textMuted} />
            <Text numberOfLines={1} className="text-xs text-text-secondary">
              {asset.location_text}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Right Price + Dual Actions */}
      <View className="w-[215px] shrink-0 items-end justify-between self-stretch gap-3">
        <View className="items-end">
          <Text className="text-[11px] font-medium text-text-secondary">
            Daily rate
          </Text>
          <View className="flex-row items-baseline gap-1">
            <Text className="text-lg font-bold text-navy-900">{dailyPrice}</Text>
            <Text className="text-xs text-text-secondary">/day</Text>
          </View>
          <Text className="text-[11px] text-text-muted">Deposit: {deposit}</Text>
        </View>

        <View className="flex-row items-center gap-2">
          <Pressable
            accessibilityRole="button"
            onPress={(e) => {
              e.stopPropagation();
              handleOpenDetails();
            }}
            className="rounded-lg border border-line bg-surface px-3 py-2 active:bg-surface-sunken"
          >
            <Text className="text-xs font-bold text-navy-900">View details</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={(e) => {
              e.stopPropagation();
              onRentNow(asset);
            }}
            className="rounded-lg bg-navy-900 px-3.5 py-2 active:bg-navy-800"
          >
            <Text className="text-xs font-bold text-white">Rent Now</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

