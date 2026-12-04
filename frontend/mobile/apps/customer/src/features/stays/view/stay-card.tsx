import { Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { ArrowRight, Heart, MapPin, ShieldCheck, Star, Users } from "lucide-react-native";
import { Pressable, View } from "react-native";

import {
  formatPaise,
  pricePeriodOf,
  roomOccupancyLabel,
  stayLengthLabel,
  type StayPropertySummary,
} from "../model";
import { THEME_COLORS } from "../theme-colors";
import { useSavedItems } from "../use-saved-items";
import { getAmenityIcon } from "./amenity-icon";
import { resolveImageUrl } from "@/features/catalog/category-artwork";

export function StayCard({ property }: { property: StayPropertySummary }) {
  const router = useRouter();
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
  // The listing's own photo and host, or nothing, as on the web: never a stand-in.
  const imageUrl = resolveImageUrl(
    (Array.isArray(rawMedia) && rawMedia[0]?.url) || property.image_urls?.[0],
  );

  const hostName =
    property.host_name ||
    property.partner?.company_name ||
    property.partner?.full_name ||
    null;

  const rawPref =
    property.tenant_preference ||
    (typeof property.structured_fields?.tenant_preference === "string"
      ? property.structured_fields.tenant_preference
      : undefined);
  const tenantLabel =
    rawPref === "BACHELOR_MALE"
      ? "Bachelor (M)"
      : rawPref === "BACHELOR_FEMALE"
        ? "Ladies Only"
        : rawPref === "FAMILY"
          ? "Family Only"
          : rawPref === "WORKING_PROFESSIONAL"
            ? "Professionals"
            : null;

  const primaryUnit = property.units?.[0];
  const occupancy = primaryUnit
    ? roomOccupancyLabel(primaryUnit, property.room_style)
    : null;
  const amenities = (property.amenities ?? []).slice(0, 3);

  const handlePress = () => {
    router.push(`/stays/${property.slug || property.id}` as never);
  };

  return (
    <Pressable
      accessibilityLabel={`View ${property.title}`}
      onPress={handlePress}
      className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xs active:border-line-strong active:shadow-raised"
    >
      {/* Cover Image */}
      {imageUrl ? (
        <View className="relative aspect-[16/10] w-full bg-surface-sunken">
          <Image
            source={{ uri: imageUrl }}
            contentFit="cover"
            style={{ width: "100%", height: "100%" }}
          />
        </View>
      ) : null}

      {/* Card Content */}
      <View className="gap-2.5 p-4">
        {/* Top Badges & Heart Save Button */}
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <View className="flex-row items-center gap-1">
              <ShieldCheck size={14} color={THEME_COLORS.emerald600} />
              <Text className="text-xs font-semibold text-success-text">Verified host</Text>
            </View>
            {property.average_rating ? (
              <View className="flex-row items-center gap-1 rounded bg-warning-surface px-1.5 py-0.5 border border-warning-line">
                <Star size={10} color={THEME_COLORS.amber} fill={THEME_COLORS.amber} />
                <Text className="text-[10px] font-bold text-warning-text">
                  {Number(property.average_rating).toFixed(1)}
                  {property.review_count ? ` (${property.review_count})` : ""}
                </Text>
              </View>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isHearted ? "Remove from saved" : "Save stay"}
            onPress={(e) => {
              e.stopPropagation();
              saved.toggle(property.id);
            }}
            className="size-8 items-center justify-center rounded-full bg-surface-sunken border border-line active:bg-surface-hover"
          >
            <Heart
              size={15}
              color={isHearted ? THEME_COLORS.actionDark : THEME_COLORS.muted}
              fill={isHearted ? THEME_COLORS.actionDark : "transparent"}
            />
          </Pressable>
        </View>

        {/* Title and Host */}
        <View>
          <Text numberOfLines={1} className="text-base font-extrabold text-navy-900">
            {property.title}
          </Text>
          {hostName ? (
            <Text className="mt-0.5 text-xs text-text-secondary">
              Hosted by <Text className="font-semibold text-navy-900">{hostName}</Text>
            </Text>
          ) : null}
        </View>

        {/* Description line-clamp */}
        {property.description ? (
          <Text numberOfLines={2} className="text-xs leading-relaxed text-text-secondary">
            {property.description}
          </Text>
        ) : null}

        {/* Location Text */}
        {property.location_text ? (
          <View className="flex-row items-center gap-1">
            <MapPin size={12} color={THEME_COLORS.muted} />
            <Text numberOfLines={1} className="text-xs text-text-secondary">
              {property.location_text}
            </Text>
            {property.distance_km != null ? (
              <Text className="shrink-0 text-xs font-semibold text-navy-900">
                · {property.distance_km} km away
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Tags: Tenant, Occupancy, Amenities */}
        <View className="flex-row flex-wrap gap-1.5 pt-1">
          {tenantLabel ? (
            <View className="rounded-md border border-navy-200 bg-navy-50 px-2 py-0.5">
              <Text className="text-[10px] font-bold text-navy-900">{tenantLabel}</Text>
            </View>
          ) : null}

          {occupancy ? (
            <View className="flex-row items-center gap-1 rounded-md border border-line bg-surface-sunken px-2 py-0.5">
              <Users size={10} color={THEME_COLORS.muted} />
              <Text className="text-[10px] font-medium text-text-secondary">{occupancy}</Text>
            </View>
          ) : null}

          {amenities.map((amenity) => {
            const Icon = getAmenityIcon(amenity.key);
            return (
              <View
                key={amenity.key}
                className="flex-row items-center gap-1 rounded-md border border-line bg-surface-sunken px-2 py-0.5"
              >
                <Icon size={10} color={THEME_COLORS.action} />
                <Text className="text-[10px] font-medium text-text-secondary">{amenity.label}</Text>
              </View>
            );
          })}
        </View>

        {/* Footer: Price and CTA */}
        <View className="mt-2 flex-row items-end justify-between border-t border-line/70 pt-3">
          <View className="flex-1 pr-2">
            <View className="flex-row items-baseline gap-1">
              <Text className="text-lg font-black text-navy-900">{formatPaise(minRate)}</Text>
              <Text className="text-xs font-medium text-text-secondary">
                / {period === "NIGHT" ? "night" : "month"}
              </Text>
            </View>
            <Text numberOfLines={1} className="mt-0.5 text-[10px] text-text-muted">
              {typeof property.min_stay_nights === "number" && property.min_stay_nights > 1
                ? `Minimum stay ${stayLengthLabel(property.min_stay_nights, period)} · `
                : ""}
              Enquire and the host calls you
            </Text>
          </View>

          <View className="flex-row items-center gap-1 rounded-xl bg-brand px-3 py-2">
            <Text className="text-xs font-bold text-white">Check Dates</Text>
            <ArrowRight size={13} color={THEME_COLORS.white} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}
