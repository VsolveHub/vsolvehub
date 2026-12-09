// Ported from frontend/apps/customer/features/catalog/components/promo-banners.tsx
import { Text, cn } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";

import type { PromoBanner } from "../client-queries";

export interface PromoBannersProps {
  banners: PromoBanner[];
  fallbackImageUrl?: string;
  /** Spacing around the block. The home and catalogue screens have no page padding of their own. */
  className?: string;
}

/**
 * Operations' promotional banners, laid out like a marketplace offer card: a large title,
 * one line of detail, the small print, and artwork on the right.
 *
 * Display-only. The copy comes from `/api/v1/promo-banners/`; nothing here touches price,
 * and checkout does not read banners. A banner without its own image uses the category's
 * 3D artwork from the catalogue, so every card has a picture without inventing one.
 */
export function PromoBanners({ banners, fallbackImageUrl = "", className = "mt-8" }: PromoBannersProps) {
  const { width } = useWindowDimensions();
  if (banners.length === 0) return null;

  const several = banners.length > 1;
  const wide = width >= 640;
  // The website's 88% of the screen on a phone, 70% of the page above 640px.
  const cardWidth = Math.round(wide ? (Math.min(width, 1216) - (width >= 1024 ? 64 : 48)) * 0.7 : (width - 32) * 0.88);
  const imageSize = wide ? 160 : 112;

  const cards = banners.map((banner) => {
    const imageUrl = resolveImageUrl(banner.image_url?.trim() ? banner.image_url : fallbackImageUrl);
    return (
      <View
        key={banner.id}
        style={several ? { width: cardWidth } : undefined}
        className={cn(
          "flex-row items-center justify-between gap-4 overflow-hidden rounded-[1rem] bg-site-flat p-6 sm:p-8",
          several ? "web:snap-start" : "w-full",
        )}
      >
        <View className="min-w-0 flex-1">
          <Text
            accessibilityRole="header"
            className="text-[1.6rem] font-extrabold leading-tight tracking-tight text-site-ink sm:text-[2rem]"
          >
            {banner.title}
          </Text>
          {banner.subtitle ? (
            <Text className="mt-2 text-[1rem] leading-snug text-site-ink sm:text-[1.1rem]">{banner.subtitle}</Text>
          ) : null}
          {banner.terms ? (
            <Text className="mt-5 text-[0.9rem] leading-normal text-site-ink-soft">{banner.terms}</Text>
          ) : null}
        </View>
        {imageUrl ? (
          <Image
            source={{ uri: imageUrl }}
            contentFit="contain"
            style={{ width: imageSize, height: imageSize, borderRadius: 12 }}
            accessibilityLabel=""
          />
        ) : null}
      </View>
    );
  });

  return (
    <View accessibilityLabel="Offers" className={className}>
      {several ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={cardWidth + 12}
            decelerationRate="fast"
            className="-mx-4 web:snap-x web:snap-mandatory sm:mx-0"
            contentContainerClassName="gap-3 pr-4 sm:pr-0"
          >
            {cards}
          </ScrollView>
          <View className="mt-3 flex-row justify-center gap-1.5">
            {banners.map((banner) => (
              <View key={banner.id} className="h-1 w-6 rounded-full bg-line" />
            ))}
          </View>
        </>
      ) : (
        cards
      )}
    </View>
  );
}
