// Ported from frontend/apps/customer/features/catalog/icon-catalogue/catalogue-header.tsx
// and features/catalog/components/catalog-category-rows.tsx, search-results.tsx, service-row.tsx.
// 100% faithful desktop layout matching the web customer portal when on desktop,
// while leaving the mobile version 100% unchanged.
import { Button, COLOR_TOKENS, EmptyState, FluidTextInput, MAX_FONT_SCALE, Skeleton, Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { type ElementRef, useEffect, useRef, useState } from "react";
import { DeviceEventEmitter, Pressable, RefreshControl, ScrollView, TextInput, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { useCategories, usePromoBanners, type Category, type SearchInput } from "@/features/catalog/client-queries";
import { voiceHintsFromCategories } from "@/features/catalog/voice-hints";
import { PromoBanners } from "@/features/catalog/view/promo-banners";
import { SearchHits } from "@/features/catalog/view/search-hits";
import { DesktopSiteFooter } from "@/features/session/view/desktop-site-footer";
import { useIsDesktop } from "@/lib/responsive";
import { useVoiceInput, voicePlaceholder, VoiceMessage, VoiceMicButton } from "@/features/voice";
import { ServiceIcon } from "@/features/catalog/icon-catalogue/service-icon-view";

export function CatalogScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ search?: string; q?: string; t?: string; input?: string }>();
  const isDesktop = useIsDesktop();
  const categories = useCategories();
  const promoBannersQuery = usePromoBanners();
  const [query, setQuery] = useState(typeof params.q === "string" ? params.q : "");
  // True while the words came from the mic (home's voice search lands here with `input=voice`),
  // so the server's search log can tell spoken searches from typed ones. Typing clears it.
  const [spoken, setSpoken] = useState(params.input === "voice");
  const [searchOpen, setSearchOpen] = useState(params.search === "1" || params.search === "true" || !!params.t);
  const scrollViewRef = useRef<ElementRef<typeof ScrollView>>(null);
  const inputRef = useRef<ElementRef<typeof TextInput>>(null);

  const focusInput = () => {
    setSearchOpen(true);
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
    setTimeout(() => {
      inputRef.current?.focus();
    }, 80);
  };

  useEffect(() => {
    if (params.search === "1" || params.search === "true" || params.t) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- focuses the native search input when the route asks for it
      focusInput();
    }
  }, [params.search, params.t]);

  const [prevQParam, setPrevQParam] = useState(params.q);
  if (params.q !== prevQParam) {
    setPrevQParam(params.q);
    if (typeof params.q === "string" && params.q !== query) {
      setQuery(params.q);
      setSpoken(params.input === "voice");
      setSearchOpen(true);
    }
  }

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener("open-catalog-search", () => {
      focusInput();
    });
    return () => sub.remove();
  }, []);
  const [refreshing, setRefreshing] = useState(false);
  const open = searchOpen || query.trim().length > 0;
  // Home's voice search lands here, so the customer can speak again without going back. The words
  // fill the box and the results below follow them, exactly as typing does.
  const hear = (text: string) => {
    setSpoken(true);
    setQuery(text);
  };
  const voice = useVoiceInput({
    inputRef,
    onPartial: hear,
    onFinal: hear,
    // The words this catalogue is made of, so "AC" or "geyser" is heard as that.
    hints: voiceHintsFromCategories(categories.data),
  });

  const onRefresh = async () => {
    setRefreshing(true);
    await categories.refetch();
    setRefreshing(false);
  };

  return (
    <ScrollView

      ref={scrollViewRef}
      className="flex-1 bg-warm-50"
      contentContainerClassName={isDesktop ? "pb-0 pt-0" : "px-4 pb-6 pt-4"}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
      }
    >
      <View className={isDesktop ? "mx-auto w-full max-w-5xl px-6 py-6 min-h-[calc(100vh-180px)]" : "w-full"}>
        {/* Header Bar */}
        <View className="flex-row items-center gap-2">
          <Text className={isDesktop ? "flex-1 text-2xl font-extrabold tracking-tight text-navy-900" : "flex-1 text-xl font-extrabold tracking-tight text-text"}>
            All services
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={open ? "Close search" : "Search services"}
            accessibilityState={{ expanded: open }}
            onPress={() => {
              if (open) {
                voice.stop();
                setQuery("");
                setSearchOpen(false);
                if (params.search || params.q || params.t) {
                  router.setParams({ search: undefined, q: undefined, t: undefined });
                }
                return;
              }
              focusInput();

            }}
            className="h-11 w-11 items-center justify-center rounded-control hover:bg-surface-hover"
          >
            {open ? (
              <Svg viewBox="0 0 24 24" width={24} height={24} fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={2}>
                <Path d="M18 6 6 18" strokeLinecap="round" />
                <Path d="m6 6 12 12" strokeLinecap="round" />
              </Svg>
            ) : (
              <Svg viewBox="0 0 24 24" width={24} height={24} fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={2}>
                <Circle cx={11} cy={11} r={8} />
                <Path d="m21 21-4.3-4.3" strokeLinecap="round" />
              </Svg>
            )}
          </Pressable>
        </View>

        {open ? (
          <View className="mt-3">
            <View className="h-11 flex-row items-center rounded-full border border-line/80 bg-surface-sunken pl-4 pr-1">
              <Svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={2}>
                <Circle cx={11} cy={11} r={7} />
                <Path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </Svg>
              <FluidTextInput
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                value={query}
                onChangeText={(text) => {
                  setSpoken(false);
                  setQuery(text);
                }}
                placeholder={voicePlaceholder(voice.listening, "Search services...", "AC repair")}
                placeholderTextColor={COLOR_TOKENS.textMuted}
                autoFocus
                ref={inputRef}
                style={{ outline: "none" } as never}
                className="ml-3 h-11 flex-1 text-sm font-medium text-navy-900"
              />
              <VoiceMicButton voice={voice} className="ml-1" />
            </View>
            <VoiceMessage voice={voice} className="px-4" />
          </View>
        ) : null}

        {categories.isPending ? <CatalogSkeleton isDesktop={isDesktop} /> : null}
        {categories.isError ? (
          <View className="mt-6">
            <EmptyState
              title="We could not load the catalogue"
              description="Check your connection and try again."
              action={<Button onPress={() => void categories.refetch()}>Try again</Button>}
            />
          </View>
        ) : null}
        {categories.data ? (
          query.trim().length > 0 ? (
            <SearchHits
              categories={categories.data}
              query={query.trim()}
              input={(spoken ? "voice" : "typed") satisfies SearchInput}
            />
          ) : (
            <>
              <PromoBanners banners={promoBannersQuery.data ?? []} fallbackImageUrl="" className="my-6 px-4" />
              <CategoryRows categories={categories.data} isDesktop={isDesktop} />
            </>
          )
        ) : null}
      </View>

      {/* Desktop Site Footer */}
      {isDesktop ? <DesktopSiteFooter /> : null}
    </ScrollView>
  );
}

function CategoryRows({ categories, isDesktop }: { categories: Category[]; isDesktop: boolean }) {
  const router = useRouter();
  const rows = categories
    .map((category) => ({
      category,
      subcategories: category.subcategories.filter((subcategory) => subcategory.service_count > 0),
    }))
    .filter(({ subcategories }) => subcategories.length > 0);

  if (rows.length === 0) {
    return (
      <View className="mt-6">
        <EmptyState title="No services are published yet" description="Our catalogue is being set up. Please check back shortly." />
      </View>
    );
  }

  return (
    <View className="mt-3 gap-8 pb-8 sm:gap-10">
      {rows.map(({ category, subcategories }) => (
        <View key={category.id}>
          <View className="mb-3 min-h-11 flex-row items-center gap-3 border-b border-line/70">
            <Text className={isDesktop ? "min-w-0 flex-1 text-lg font-extrabold tracking-tight text-navy-900" : "min-w-0 flex-1 text-base font-extrabold tracking-tight text-text"}>
              {category.name}
            </Text>
            {subcategories.length > 3 ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`See all ${category.name} subcategories`}
                onPress={() => router.push(`/catalog/${category.slug}` as never)}
                className="min-h-11 flex-row items-center gap-1 px-1 group"
              >
                <Text className="text-sm font-bold text-action-strong group-hover:underline">See all</Text>
                <Svg viewBox="0 0 20 20" width={16} height={16} fill="none" stroke={COLOR_TOKENS.actionStrong} strokeWidth={1.9}>
                  <Path d="m7.5 4.5 5.5 5.5-5.5 5.5" strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
              </Pressable>
            ) : null}
          </View>
          <ScrollView

            horizontal
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={isDesktop ? 144 : 104}
            contentContainerClassName={isDesktop ? "gap-4 pb-2" : "gap-3 pr-4"}
            className={isDesktop ? "" : "-mx-4"}
            style={isDesktop ? undefined : { marginHorizontal: -16 }}
            contentContainerStyle={isDesktop ? undefined : { paddingHorizontal: 16 }}
          >
            {subcategories.map((subcategory) => (
              <Pressable
                key={subcategory.id}
                accessibilityRole="link"
                onPress={() => router.push(`/catalog/${category.slug}?tile=${subcategory.slug}` as never)}
                className={isDesktop ? "w-[128px] items-center gap-2 group hover:scale-[1.03]" : "w-[92px] items-center gap-2"}
              >
                <TilePhoto
                  imageUrl={subcategory.image_url}
                  iconKey={subcategory.icon_key}
                  isDesktop={isDesktop}
                />
                <Text
                  className={
                    isDesktop
                      ? "w-full text-center text-sm font-bold leading-tight text-navy-900"
                      : "w-full text-center text-xs font-semibold leading-tight text-text"
                  }
                >
                  {subcategory.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ))}
    </View>
  );
}

function TilePhoto({
  imageUrl,
  iconKey,
  isDesktop = false,
}: {
  imageUrl: string;
  iconKey?: string;
  isDesktop?: boolean;
}) {
  const [loadError, setLoadError] = useState(false);
  const resolved = resolveImageUrl(imageUrl);
  const isCover = resolved ? (resolved.includes("/Service%20Cover/") || resolved.includes("/Service Cover/")) : false;

  return (
    <View
      className={
        isDesktop
          ? "aspect-square w-full items-center justify-center overflow-hidden rounded-2xl bg-warm-100 border border-warm-200/70 shadow-xs hover:border-action hover:bg-action-surface"
          : "aspect-square w-full items-center justify-center overflow-hidden rounded-card bg-warm-100"
      }
    >
      {resolved && !loadError ? (
        <Image
          source={{ uri: resolved }}
          contentFit={isCover ? "contain" : "cover"}
          style={isCover ? { width: "74%", height: "74%" } : { width: "100%", height: "100%" }}
          onError={() => setLoadError(true)}
        />
      ) : (
        <ServiceIcon iconKey={iconKey} size={isDesktop ? 32 : 26} color={COLOR_TOKENS.text} strokeWidth={1.8} />
      )}
    </View>
  );
}

function CatalogSkeleton({ isDesktop = false }: { isDesktop?: boolean }) {
  return (
    <View className="mt-6 gap-8">
      {Array.from({ length: 3 }, (_, row) => (
        <View key={row}>
          <Skeleton className="mb-3 h-5 w-32" />
          <View className="flex-row gap-3">
            {Array.from({ length: isDesktop ? 6 : 3 }, (_, tile) => (
              <View key={tile} className={isDesktop ? "w-[128px] gap-2" : "w-[92px] gap-2"}>
                <Skeleton className="aspect-square w-full rounded-2xl" />
                <Skeleton className="mx-auto h-3 w-4/5" />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}
