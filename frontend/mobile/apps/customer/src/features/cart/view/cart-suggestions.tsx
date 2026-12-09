// Ported from frontend/apps/customer/features/cart/view/cart-suggestions.tsx
import { Button, COLOR_TOKENS, Text, cn, formatMoney } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { useServiceDetail, type ServiceCard } from "@/features/catalog/client-queries";
import { ServiceIcon } from "@/features/catalog/icon-catalogue/service-icon-view";
import { isServiceCoverUrl } from "@/features/catalog/service-cover";
import { ServiceVariantSheet } from "@/features/catalog/view/service-screen";

/**
 * A suggestion with more than one option opens those options in a sheet over the cart (owner
 * decision 2026-11-29; the web still links to the service page). Picking between them is the
 * customer's decision, so nothing is added until they tap Add on one, and they never leave the
 * cart to make it.
 */
export function CartSuggestions({
  suggestions,
  onAdd,
  addingVariantId,
  isAdding,
}: {
  suggestions: readonly ServiceCard[];
  onAdd: (variantId: string) => void;
  addingVariantId: string | null;
  isAdding: boolean;
}) {
  const router = useRouter();
  const [choosing, setChoosing] = useState<ServiceCard | null>(null);

  // The sheet outlives the strip: adding an option changes the cart, the suggestions are asked
  // again for the new cart, and the strip may empty or vanish while the customer is still choosing.
  const options = choosing ? <SuggestionOptions card={choosing} onClose={() => setChoosing(null)} /> : null;
  if (suggestions.length === 0) return options;

  return (
    <View className="mt-6">
      <Text className="text-base font-bold text-text">Add to the same visit</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 pt-3">
        {suggestions.map((card) => (
          <View key={card.slug} className="w-56 rounded-card border border-line bg-surface p-3 sm:p-4">
            <Pressable accessibilityRole="link" onPress={() => router.push(`/catalog/${card.category_slug}/${card.slug}` as never)}>
              <SuggestionPhoto card={card} />
              <Text className="text-sm font-semibold text-text">{card.name}</Text>
              <Text numberOfLines={1} className="mt-1 text-xs text-text-secondary">
                {card.short_description}
              </Text>
            </Pressable>
            {/* Pinned to the bottom, so prices and buttons line up across the row. */}
            <View className="mt-auto pt-3">
              {card.starting_price !== null ? (
                <Text className="text-base font-bold text-text">
                  <Text className="text-xs uppercase tracking-[0.08em] text-text-muted">Starts at </Text>
                  {formatMoney(card.starting_price.amount_paise)}
                </Text>
              ) : null}
              {card.bookable_variant_id !== null ? (
                <Button
                  variant="secondary"
                  size="sm"
                  block
                  className="mt-2"
                  loading={isAdding && addingVariantId === card.bookable_variant_id}
                  disabled={isAdding}
                  onPress={() => onAdd(card.bookable_variant_id as string)}
                >
                  Add
                </Button>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Choose an option for ${card.name}`}
                  onPress={() => setChoosing(card)}
                  className="mt-2 min-h-11 items-center justify-center rounded-md border border-line-strong px-3 py-1.5"
                >
                  <Text className="text-xs font-semibold text-text">Choose an option</Text>
                </Pressable>
              )}
            </View>
          </View>
        ))}
      </ScrollView>

      {options}
    </View>
  );
}

function SuggestionPhoto({ card }: { card: ServiceCard }) {
  const [failed, setFailed] = useState(false);
  const imageUrl = resolveImageUrl(card.cover?.url);
  // Cut-out artwork is shown whole on the card; photographs fill it.
  const isCoverIcon = imageUrl
    ? isServiceCoverUrl(imageUrl) || imageUrl.includes("/catalog/tiles/")
    : false;

  return (
    <View
      className={cn("mb-3 w-full overflow-hidden rounded-xl bg-warm-100", isCoverIcon && "p-3")}
      style={{ aspectRatio: 16 / 10 }}
    >
      {imageUrl && !failed ? (
        <Image
          source={{ uri: imageUrl }}
          accessibilityLabel={card.cover?.alt_text || card.name}
          contentFit={isCoverIcon ? "contain" : "cover"}
          style={{ width: "100%", height: "100%" }}
          onError={() => setFailed(true)}
        />
      ) : (
        <View className="size-full items-center justify-center bg-surface-sunken">
          <ServiceIcon iconKey={card.icon_key} size={40} color={COLOR_TOKENS.textMuted} strokeWidth={1.8} />
        </View>
      )}
    </View>
  );
}

function SuggestionOptions({ card, onClose }: { card: ServiceCard; onClose: () => void }) {
  const router = useRouter();
  const detail = useServiceDetail(card.slug);
  // A service booked through a request (a crew, quotes, a site visit) is not added option by
  // option even on its own page, so it still opens that page, as before.
  const startsWithRequest = (detail.data?.request_archetypes.length ?? 0) > 0;

  useEffect(() => {
    if (!startsWithRequest) return;
    onClose();
    router.push(`/catalog/${card.category_slug}/${card.slug}` as never);
  }, [startsWithRequest, onClose, router, card.category_slug, card.slug]);

  return (
    <ServiceVariantSheet
      serviceSlug={card.slug}
      serviceName={card.name}
      open={!startsWithRequest}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onViewCart={onClose}
    />
  );
}
