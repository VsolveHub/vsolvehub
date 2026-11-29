// Ported from frontend/apps/customer/features/cart/view/cart-suggestions.tsx
import { Button, Text, formatMoney } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { useServiceDetail, type ServiceCard } from "@/features/catalog/client-queries";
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
      <Text className="mt-1 text-sm text-text-secondary">
        The same professional can do these while they are with you, so there is no second visit fee.
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 pt-4">
        {suggestions.map((card) => (
          <View key={card.slug} className="w-56 rounded-card border border-line bg-surface p-4">
            <Pressable accessibilityRole="link" onPress={() => router.push(`/catalog/${card.category_slug}/${card.slug}` as never)}>
              <Text className="text-sm font-semibold text-text">{card.name}</Text>
              <Text className="mt-1 text-xs text-text-secondary" numberOfLines={2}>
                {card.short_description}
              </Text>
            </Pressable>
            <View className="mt-3">
              {card.starting_price !== null ? (
                <Text className="text-base font-bold text-text">
                  <Text className="text-[0.6875rem] uppercase tracking-[0.08em] text-text-muted">Starts at </Text>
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
                  className="mt-2 items-center rounded-md border border-line-strong px-3 py-1.5"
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
