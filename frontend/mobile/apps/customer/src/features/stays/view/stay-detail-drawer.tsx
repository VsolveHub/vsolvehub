import { useQuery } from "@tanstack/react-query";
import {
  COLOR_TOKENS,
  ErrorState,
  Skeleton,
  Text,
  ErrorScrollScope,
  useScrollToError,
} from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { MapPin, ShieldCheck, X } from "lucide-react-native";
import { useState, useRef, type ComponentRef } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { useSafeAreaInsets } from "react-native-safe-area-context";
import { startingPriceText, type StayPropertySummary } from "../model";
import { fetchStayProperty } from "../queries";
import { StayActionPanel, type StayActionMode } from "./stay-action-panel";
import { StayImageGallery } from "./stay-image-gallery";

export interface StayDetailDrawerProps {
  property: StayPropertySummary;
  onClose: () => void;
}

/** The list's side drawer. Same pieces as the stay page: gallery, then the Enquire / Visit panel. */
export function StayDetailDrawer({ property, onClose }: StayDetailDrawerProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<StayActionMode>("enquire");
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const errorScroll = useScrollToError(scrollRef);
  const slug = property.slug || property.id;

  const detailQuery = useQuery({
    queryKey: ["stay-property", slug],
    queryFn: () => fetchStayProperty(slug),
    staleTime: 30_000,
  });
  const resolved = detailQuery.data;
  // The browse response already carries the photos used by the web drawer.
  // Keep them visible while the full property request loads.
  const media = property.media ?? [];


  const openFullPage = () => {
    onClose();
    router.push(`/stays/${slug}`);
  };

  return (
    <View style={{ flex: 1, minHeight: 0 }} className="bg-surface lg:pb-20">
      <View className="flex-row items-start justify-between gap-3 border-b border-line px-5 pb-3 pt-4">
        <View className="min-w-0 flex-1">
          <View className="mb-0.5 flex-row items-center gap-1">
            <ShieldCheck size={14} color={COLOR_TOKENS.successText} />
            <Text className="text-[11px] font-semibold text-success-text">Verified host</Text>
          </View>
          <Text numberOfLines={2} className="text-base font-extrabold leading-snug text-text">
            {property.title}
          </Text>
          <Text className="mt-0.5 text-xs text-text-secondary">
              Listed by a <Text className="font-semibold text-text">verified owner</Text>
            </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close stay details"
          onPress={onClose}
          hitSlop={8}
          className="size-11 items-center justify-center rounded-full"
        >
          <X size={16} color={COLOR_TOKENS.text} />
        </Pressable>
      </View>

      <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerClassName="gap-4 px-5 py-4">
        {media.length > 0 ? <StayImageGallery media={media} title={property.title} /> : null}

        {property.location_text ? (
          <View className="flex-row items-start gap-2 rounded-card border border-line bg-surface-sunken px-3.5 py-2.5">
            <MapPin size={14} color={COLOR_TOKENS.actionStrong} style={{ marginTop: 2 }} />
            <Text numberOfLines={2} className="flex-1 text-xs text-text-secondary">
              {property.location_text}
            </Text>
          </View>
        ) : null}

        {detailQuery.isError ? (
          <ErrorState
            title="Could not load this stay"
            message="Try loading it again."
            actionLabel="Retry"
            onAction={() => void detailQuery.refetch()}
          />
        ) : !resolved ? (
          <View className="gap-3">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-40 w-full" />
          </View>
        ) : (
          <ErrorScrollScope scroll={errorScroll}>
            <StayActionPanel
              property={resolved}
              mode={mode}
              onModeChange={setMode}
              onViewProperty={openFullPage}
            />
          </ErrorScrollScope>
        )}
      </ScrollView>

      <View className="flex-row items-center justify-between gap-3 border-t border-line bg-surface px-5 pt-3" style={{ paddingBottom: Math.max(12, insets.bottom) }}>
        <View className="max-w-[55%]">
          <Text className="text-[11px] uppercase text-text-secondary">Starts at</Text>
          <Text className="text-base font-extrabold text-text">
            {startingPriceText(resolved ?? property)}
          </Text>
        </View>
        <Pressable className="min-w-0 flex-1" accessibilityRole="link" onPress={openFullPage} hitSlop={8}>
          <Text className="text-right text-xs font-bold text-action-strong">See full property details →</Text>
        </Pressable>
      </View>
    </View>
  );
}
