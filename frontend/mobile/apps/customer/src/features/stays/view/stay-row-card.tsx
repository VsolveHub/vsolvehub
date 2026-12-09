import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Building2, Heart, MapPin, Star, Users } from "lucide-react-native";
import { Pressable, useWindowDimensions, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import {
  formatPaise,
  pricePeriodOf,
  roomOccupancyLabel,
  type StayPropertySummary,
} from "../model";
import { THEME_COLORS } from "../theme-colors";
import { useSavedItems } from "../use-saved-items";
import { getAmenityIcon } from "./amenity-icon";

export interface StayRowCardProps {
  property: StayPropertySummary;
  isSelected?: boolean;
  onCheckDates: (property: StayPropertySummary) => void;
}

export function StayRowCard({
  property,
  isSelected = false,
  onCheckDates,
}: StayRowCardProps) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const saved = useSavedItems("stay");
  const isHearted = saved.isSaved(property.id);

  const period = pricePeriodOf(property.price_period);
  const minRate =
    property.units && property.units.length > 0
      ? property.units.reduce(
        (min, u) => (u.nightly_rate_paise < min ? u.nightly_rate_paise : min),
        property.units[0]?.nightly_rate_paise ?? 0,
      )
      : property.min_price_paise ?? 0;

  const rawMedia = (property as { media?: { url?: string }[] }).media;
  const imageUrl = resolveImageUrl(
    (Array.isArray(rawMedia) && rawMedia[0]?.url) || property.image_urls?.[0],
  );

  const hostName =
    property.host_name ||
    property.partner?.company_name ||
    property.partner?.full_name ||
    null;

  const primaryUnit = property.units?.[0];
  const occupancy = primaryUnit
    ? roomOccupancyLabel(primaryUnit, property.room_style)
    : null;
  const amenities = (property.amenities ?? []).slice(0, 2);

  const handleOpenDetails = () => {
    router.push(`/stays/${property.slug || property.id}` as never);
  };

  // Phone: the website's `sm:hidden` card, value for value (14/16 photo, 13.5/14 title, one
  // line of place and room, the starting rate and Check Dates on one footer row).
  // The wide row starts at the website's `md`, below the app's own desktop switch.
  if (width < 768) {
    const wide400 = width >= 400;
    const placeLine = property.location_text
      ? `${property.location_text}${occupancy ? ` · ${occupancy}` : ""}`
      : hostName
        ? `Hosted by ${hostName}`
        : null;
    return (
      <Pressable
        accessibilityLabel={`View ${property.title}`}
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
              <Image source={{ uri: imageUrl }} contentFit="cover" style={{ width: "100%", height: "100%" }} />
            ) : (
              <Building2 size={24} color={COLOR_TOKENS.textSecondary} strokeWidth={1.6} />
            )}
          </View>

          <View className="min-w-0 flex-1">
            <View className="flex-row items-start justify-between gap-1.5">
              <Text
                numberOfLines={2}
                className={`min-w-0 flex-1 font-bold leading-snug text-navy-900 ${wide400 ? "text-sm" : "text-[13.5px]"}`}
              >
                {property.title}
              </Text>
              <Pressable
                accessibilityLabel={isHearted ? "Remove saved item" : "Save item"}
                accessibilityState={{ selected: isHearted }}
                hitSlop={6}
                onPress={(e) => {
                  e.stopPropagation();
                  saved.toggle(property.id);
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

            {placeLine ? (
              <Text
                numberOfLines={1}
                className={`mt-1 text-text-secondary ${wide400 ? "text-xs" : "text-[11.5px]"}`}
              >
                {placeLine}
              </Text>
            ) : null}
          </View>
        </View>

        <View className="flex-row items-center justify-between gap-2 border-t border-line/50 pt-2">
          <View className="min-w-0">
            <Text className="text-[10px] font-medium leading-3 text-text-muted">Starts at</Text>
            <Text numberOfLines={1} className="mt-0.5 text-[13px] font-extrabold text-navy-900">
              {formatPaise(minRate)}
              <Text className="text-[11px] font-medium text-text-secondary">
                /{period === "NIGHT" ? "night" : "mo"}
              </Text>
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Check dates for ${property.title}`}
            onPress={(e) => {
              e.stopPropagation();
              onCheckDates(property);
            }}
            className="h-8 shrink-0 items-center justify-center rounded-lg bg-navy-900 px-3.5 shadow-xs active:bg-navy-800"
          >
            <Text className="text-xs font-bold text-white">Check Dates</Text>
          </Pressable>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityLabel={`View ${property.title}`}
      onPress={handleOpenDetails}
      className={`flex-row items-center gap-4 rounded-2xl border p-4 shadow-2xs transition-colors active:opacity-95 ${
        isSelected
          ? "border-navy-900/60 bg-action-surface/40"
          : "border-warm-200 bg-white hover:border-line-strong"
      }`}
    >
      {/* Thumbnail */}
      {imageUrl ? (
        <View className="h-24 w-32 shrink-0 overflow-hidden rounded-xl border border-line bg-surface-sunken">
          <Image
            source={{ uri: imageUrl }}
            contentFit="cover"
            style={{ width: "100%", height: "100%" }}
          />
        </View>
      ) : (
        <View className="h-24 w-32 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-sunken">
          <Building2 size={24} color={COLOR_TOKENS.textMuted} />
        </View>
      )}

      {/* Middle Details */}
      <View className="min-w-0 flex-1 gap-1.5">
        <View className="flex-row items-center gap-2">
          <Text
            className="shrink text-base font-bold text-navy-900"
            numberOfLines={1}
          >
            {property.title}
          </Text>
          {property.average_rating ? (
            <View className="flex-row items-center gap-1 rounded border border-warning-line bg-warning-surface px-1.5 py-0.5">
              <Star size={10} color={THEME_COLORS.amber} fill={THEME_COLORS.amber} />
              <Text className="text-[10px] font-bold text-warning-text">
                {property.average_rating.toFixed(1)}
              </Text>
            </View>
          ) : null}
          <Pressable
            accessibilityLabel={
              isHearted ? "Remove from saved stays" : "Save stay listing"
            }
            hitSlop={8}
            onPress={(e) => {
              e.stopPropagation();
              saved.toggle(property.id);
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

        {hostName ? (
          <Text numberOfLines={1} className="text-xs text-text-secondary">
            Hosted by{" "}
            <Text className="font-semibold text-navy-900">{hostName}</Text>
          </Text>
        ) : null}

        {property.location_text ? (
          <View className="flex-row items-center gap-1">
            <MapPin size={12} color={COLOR_TOKENS.textMuted} />
            <Text numberOfLines={1} className="text-xs text-text-secondary">
              {property.location_text}
            </Text>
          </View>
        ) : null}

        {occupancy || amenities.length > 0 ? (
          <View className="flex-row flex-wrap items-center gap-1.5 pt-0.5">
            {occupancy ? (
              <View className="flex-row items-center gap-1 rounded-md border border-line bg-surface-sunken px-2 py-0.5">
                <Users size={11} color={COLOR_TOKENS.textSecondary} />
                <Text className="text-[11px] font-medium text-text-secondary">
                  {occupancy}
                </Text>
              </View>
            ) : null}
            {amenities.map((amenity) => {
              const IconComp = getAmenityIcon(amenity.key);
              return (
                <View
                  key={amenity.key}
                  className="flex-row items-center gap-1 rounded-md border border-line bg-surface-sunken px-2 py-0.5"
                >
                  <IconComp size={11} color={COLOR_TOKENS.textSecondary} />
                  <Text className="text-[11px] font-medium text-text-secondary">
                    {amenity.label}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}
      </View>

      {/* Right Price + Dual Actions */}
      <View className="w-[215px] shrink-0 items-end justify-between self-stretch gap-3">
        <View className="items-end">
          <Text className="text-[11px] font-medium text-text-secondary">
            Starts at
          </Text>
          <View className="flex-row items-baseline gap-1">
            <Text className="text-lg font-bold text-navy-900">
              {formatPaise(minRate)}
            </Text>
            <Text className="text-xs text-text-secondary">
              / {period === "NIGHT" ? "night" : "month"}
            </Text>
          </View>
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
              onCheckDates(property);
            }}
            className="rounded-lg bg-navy-900 px-3.5 py-2 active:bg-navy-800"
          >
            <Text className="text-xs font-bold text-white">Check Dates</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

