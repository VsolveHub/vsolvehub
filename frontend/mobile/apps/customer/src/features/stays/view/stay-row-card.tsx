// Ported from frontend/apps/customer/features/stays/view/stay-row-card.tsx
import { FeaturedTag, FeaturedTitle } from "./featured-tag";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Building2, Heart, MapPin, Star, Users } from "lucide-react-native";
import { Pressable, useWindowDimensions, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import {
  roomOccupancyLabel,
  startingPriceText,
  type StayPropertySummary,
} from "../model";
import { THEME_COLORS } from "../theme-colors";
import { useSavedItems } from "../use-saved-items";
import { getAmenityIcon } from "./amenity-icon";

export interface StayRowCardProps {
  property: StayPropertySummary;
  availableWidth?: number;
  isSelected?: boolean;
  onQuickCheck: (property: StayPropertySummary) => void;
}

export function StayRowCard({
  property,
  availableWidth,
  isSelected = false,
  onQuickCheck,
}: StayRowCardProps) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const saved = useSavedItems("stay");
  const isHearted = saved.isSaved(property.id);

  const primaryUnit = property.units?.[0];
  const occupancy = primaryUnit
    ? roomOccupancyLabel(primaryUnit, property.room_style)
    : null;
  const amenities = (property.amenities ?? []).slice(0, 2);
  const imageUrl = resolveImageUrl(
    (Array.isArray(property.media) && property.media[0]?.url) ||
      (Array.isArray(property.units) && property.units[0]?.media?.[0]?.url) ||
      null,
  );

  const averageRating = property.average_rating;
  const distanceKm = property.distance_km;

  const rawPref =
    (property as { tenant_preference?: string }).tenant_preference ||
    (property as { structured_fields?: { tenant_preference?: string } }).structured_fields
      ?.tenant_preference;
  const tenantLabel =
    rawPref === "BACHELOR_MALE"
      ? "Bachelor (M)"
      : rawPref === "BACHELOR_FEMALE"
        ? "Women"
        : rawPref === "FAMILY"
          ? "Family Only"
          : rawPref === "WORKING_PROFESSIONAL"
            ? "Professionals"
            : null;

  const handleOpenDetails = () => {
    router.push(`/stays/${property.slug || property.id}` as never);
  };

  // Phone: the website's `sm:hidden` card, value for value (14/16 photo, 13.5/14 title, one
  // line of place and room, a line of who it suits, distance and rating, then the starting
  // price and Enquire on one footer row). The entire card opens the stay.
  // The drawer and sidebar can leave a phone-sized column even on a wide tablet.
  if (width < 768 || (availableWidth !== undefined && availableWidth < 560)) {
    const wide400 = width >= 400 && (availableWidth === undefined || availableWidth >= 275);
    const titleClass = `font-bold leading-snug text-navy-900 ${wide400 ? "text-sm" : "text-[13.5px]"}`;
    return (
      <Pressable accessibilityRole="link" onPress={handleOpenDetails} className={property.is_featured?"gap-2.5 rounded-2xl border border-site-featured-line bg-surface p-3 shadow-2xs ring-1 ring-site-featured-ring":"gap-2.5 rounded-2xl border border-line bg-surface p-3 shadow-2xs"}>
        <View className="flex-row items-start gap-2.5">
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={property.title}
            onPress={handleOpenDetails}
            className={`${wide400 ? "size-16" : "size-14"} shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-surface-sunken shadow-xs`}
          >
            {imageUrl ? (
              <Image
                source={{ uri: imageUrl }}
                contentFit="cover"
                contentPosition={{ left: "50%", top: "35%" }}
                style={{ width: "100%", height: "100%" }}
              />
            ) : (
              <Building2 size={24} color={COLOR_TOKENS.textSecondary} strokeWidth={1.6} />
            )}
          </Pressable>

          <View className="min-w-0 flex-1">
            <View className="flex-row items-start justify-between gap-1.5">
              <Pressable
                accessibilityRole="link"
                onPress={handleOpenDetails}
                className="relative min-w-0 flex-1"
              >
                {property.is_featured ? (
                  <FeaturedTitle title={property.title} className={titleClass} />
                ) : (
                  <Text numberOfLines={2} className={titleClass}>{property.title}</Text>
                )}
              </Pressable>
              <Pressable
                accessibilityLabel={isHearted ? "Remove saved item" : "Save item"}
                accessibilityState={{ selected: isHearted }}
                hitSlop={6}
                onPress={event=>{event.stopPropagation();saved.toggle(property.id)}}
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

            <Text
              numberOfLines={1}
              className={`mt-1 text-text-secondary ${wide400 ? "text-xs" : "text-[11.5px]"}`}
            >
              {property.location_text
                ? `${property.location_text}${occupancy ? ` · ${occupancy}` : ""}`
                : "Listed by a verified owner"}
            </Text>
            <View className="mt-1 flex-row flex-wrap items-center gap-2">
              {tenantLabel ? (
                <Text className="text-xs text-text-secondary">{tenantLabel}</Text>
              ) : null}
              {distanceKm != null ? (
                <Text className="text-xs text-text-secondary">· {distanceKm} km</Text>
              ) : null}
              <Text className="text-xs text-text-secondary">
                {averageRating ? `★ ${averageRating}` : "New"}
              </Text>
            </View>
          </View>
        </View>

        <View className="flex-row flex-wrap items-center justify-between gap-2 border-t border-line/50 pt-2">
          <View className="min-w-0">
            <Text className="text-[10px] font-medium leading-3 text-text-muted">Starts at</Text>
            <Text className="mt-0.5 text-[13px] font-extrabold text-navy-900">
              {startingPriceText(property)}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={event=>{event.stopPropagation();onQuickCheck(property)}}
            className="min-h-11 shrink-0 items-center justify-center rounded-lg bg-navy-900 px-3.5 shadow-xs active:scale-95 active:bg-navy-800"
          >
            <Text className="text-xs font-bold text-white">Enquire</Text>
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
          : property.is_featured ? "border-site-featured-line bg-white ring-1 ring-site-featured-ring" : "border-warm-200 bg-white hover:border-line-strong"
      }`}
    >
      {/* Thumbnail */}
      {imageUrl ? (
        <View className="h-24 w-32 shrink-0 overflow-hidden rounded-xl border border-line bg-surface-sunken">
          <Image
            source={{ uri: imageUrl }}
            contentFit="cover"
            contentPosition={{ left: "50%", top: "35%" }}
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
        {property.is_featured ? <FeaturedTag /> : null}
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

        <Text numberOfLines={1} className="text-xs text-text-secondary">
          Listed by a <Text className="font-semibold text-navy-900">verified owner</Text>
        </Text>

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
          <Text className="text-[16px] font-extrabold text-navy-900">
            {startingPriceText(property)}
          </Text>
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
              onQuickCheck(property);
            }}
            className="rounded-lg bg-navy-900 px-3.5 py-2 active:bg-navy-800"
          >
            <Text className="text-xs font-bold text-white">Enquire</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}
