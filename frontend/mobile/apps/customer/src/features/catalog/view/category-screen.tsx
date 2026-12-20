// Ported from frontend/apps/customer/features/catalog/components/category-tile-browser.tsx
// Phone chrome from frontend/apps/customer/app/(shop)/catalog/[category]/page.tsx
import { ApiRequestError } from "@vsolve/api-client";
import {
  COLOR_TOKENS,
  PALETTE,
  BlurBackdrop,
  Button,
  ErrorState,
  FontScaleCap,
  Skeleton,
  Text as KitText,
  cn,
  formatMoney,
  type TextProps,
} from "@vsolve/mobile-ui";
import { useCart } from "@/features/checkout/queries";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowRight, ChevronLeft, ChevronRight, ClipboardList, Clock, ShoppingBag, X } from "lucide-react-native";

import { useEffect, useState } from "react";
import { Modal, Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RailLabel } from "@/features/browse/rail-label";
import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { useCategories, useCategoryServices, useServiceDetail, type Category, type ServiceCard } from "@/features/catalog/client-queries";
import { priceLineFontPx, servicePriceLine } from "@/features/catalog/price-line";
import { serviceHref } from "@/features/catalog/service-href";
import { addsToServiceCopy, durationLabel } from "@/features/catalog/service-facts";
import { PolicyList } from "@/features/catalog/view/service-screen";
import { buildServiceFaqs } from "@/features/catalog/service-faqs";
import { COVER_KINDS, coverPolicies, keepReadyItems, serviceEquipment } from "@/features/catalog/service-prep";
import { useCancellationPolicy } from "@/features/legal/queries";
import { CancellationTerms } from "./cancellation-terms";
import { IconTileGrid, SECTION_HEADING_CLASS } from "./icon-tile-grid";
import { ProcessSteps } from "./process-steps";
import { ServiceFaqPreview } from "./service-faq-preview";
import { AddToCartButton } from "@/features/catalog/view/add-to-cart-button";
import { useIsDesktop } from "@/lib/responsive";
import { TileDesktopSplitPane } from "./tile-desktop-split-pane";
import { ServiceIcon } from "@/features/catalog/icon-catalogue/service-icon-view";

/**
 * This screen is drawn at the website's text size (owner, 3–4 December 2026). Chrome on the
 * same phone shows the site at 100% whatever the phone's font-size setting is; following that
 * setting here made every name and line wrap where the website's does not.
 */
function Text(props: TextProps) {
  return <KitText maxFontSizeMultiplier={1} {...props} />;
}

export interface TileGroup {
  slug: string;
  name: string;
  description: string;
  iconKey: string;
  imageUrl: string;
  services: ServiceCard[];
}

/** The category's subcategories, in their published order, with their offerable services. */
export function groupByTile(category: Category, services: readonly ServiceCard[]): TileGroup[] {
  const bySlug = new Map<string, ServiceCard[]>();
  for (const service of services) {
    const list = bySlug.get(service.subcategory_slug) ?? [];
    list.push(service);
    bySlug.set(service.subcategory_slug, list);
  }
  return category.subcategories
    .map((subcategory) => ({
      slug: subcategory.slug,
      name: subcategory.name,
      description: subcategory.description,
      iconKey: subcategory.icon_key,
      imageUrl: subcategory.image_url,
      services: bySlug.get(subcategory.slug) ?? [],
    }))
    .filter((tile) => tile.services.length > 0);
}

/**
 * The card's one-line price: "Starts at" in grey and the amount in bold, or a short note.
 * Sized from its row, as the website sizes it from its container (`priceLineFontPx`).
 */
function PriceLineText({ service, fontSize }: { service: ServiceCard; fontSize: number }) {
  const line = servicePriceLine(service);
  if (line === null) return null;
  if (line.kind === "price") {
    return (
      <Text className="min-w-0 shrink font-medium leading-4 text-text-secondary" style={{ fontSize }}>
        Starts at <Text className="font-bold text-navy-900">{line.amount}</Text>
      </Text>
    );
  }
  return (
    <Text className="min-w-0 shrink font-bold leading-4 text-navy-900" style={{ fontSize }}>
      {line.text}
    </Text>
  );
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 404;
}

function oneParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function CatalogMissing() {
  const router = useRouter();
  return (
    <View className="mx-auto w-full max-w-lg items-center px-4 py-20">
      <Text className="text-center text-2xl font-bold text-text">We could not find that service</Text>
      <Text className="mt-2 text-center text-text-secondary">
        It may have been renamed or is no longer offered. Everything we currently do is on the services page.
      </Text>
      <Button size="lg" className="mt-6" onPress={() => router.push("/catalog" as never)}>
        Browse all services
      </Button>
    </View>
  );
}

function CatalogDown({ onRetry }: { onRetry: () => void }) {
  return (
    <View className="mx-auto w-full max-w-2xl px-4 py-16">
      <ErrorState
        title="We could not load our services"
        message="This is a problem on our side, not yours. Nothing has been booked or charged."
        actionLabel="Try again"
        onAction={onRetry}
      />
    </View>
  );
}

function ListSkeleton() {
  return (
    <View className="flex-row items-start gap-4">
      <View className="w-24 shrink-0 gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-2xl" />
        ))}
      </View>
      <View className="flex-1 gap-3">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 w-full rounded-2xl" />
        ))}
      </View>
    </View>
  );
}

function TradeMark({ iconKey }: { iconKey: string }) {
  return (
    <View className="size-12 items-center justify-center">
      <ServiceIcon iconKey={iconKey} color={COLOR_TOKENS.textSecondary} size={28} strokeWidth={1.6} />
    </View>
  );
}

function Thumb({ uri, px, iconKey, radius = "rounded-2xl" }: { uri: string; px: number; iconKey: string; radius?: string }) {
  const [loadError, setLoadError] = useState(false);
  const resolved = resolveImageUrl(uri);
  const cover = resolved ? (resolved.includes("/Service%20Cover/") || resolved.includes("/Service Cover/")) : false;
  return (
    <View className={cn("shrink-0 items-center justify-center overflow-hidden bg-surface-sunken", radius)} style={{ width: px, height: px }}>
      {resolved && !loadError ? (
        <Image
          source={{ uri: resolved }}
          contentFit={cover ? "contain" : "cover"}
          style={cover ? { width: "80%", height: "80%" } : { width: "100%", height: "100%" }}
          onError={() => setLoadError(true)}
        />
      ) : (
        <ServiceIcon iconKey={iconKey} color={COLOR_TOKENS.textSecondary} size={28} strokeWidth={1.6} />
      )}
    </View>
  );
}

function TileGraphic({ tile, px }: { tile: TileGroup; px: number }) {
  const [error, setError] = useState(false);
  const resolved = resolveImageUrl(tile.imageUrl);
  if (resolved && !error) {
    return (
      <Image
        source={{ uri: resolved }}
        contentFit="contain"
        style={{ width: px, height: px }}
        onError={() => setError(true)}
      />
    );
  }
  return <TradeMark iconKey={tile.iconKey} />;
}

function WhatYouCanBookModal({
  service,
  categorySlug,
  onClose,
}: {
  service: ServiceCard;
  categorySlug: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data: detail, isLoading } = useServiceDetail(service.slug);
  const cart = useCart().data;
  const totalItems = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const totalPrice = cart?.estimate?.subtotal?.amount_paise ? formatMoney(cart.estimate.subtotal.amount_paise) : null;

  const fallbackUrls = [
    service.cover?.url,
    detail?.cover?.url,
    ...(detail?.variants?.map((variant) => variant.image_url) ?? []),
    ...(detail?.media?.map((item) => item.url) ?? []),
  ].filter(Boolean) as string[];

  const cover = coverPolicies(detail?.policies);
  const variants = detail?.variants ?? [];
  // The same steps the service page shows under "How it works", called "Our process" here.
  const processSteps = detail?.policies?.filter((policy) => policy.kind === "PROCESS") ?? [];
  // Every section below is read from the server and hidden when it has nothing to say.
  const equipment = serviceEquipment(detail?.variants);
  const keepReady = keepReadyItems(detail?.policies);
  const cancellation = useCancellationPolicy();
  // The cancellation ladder is the priced-visit policy, so only a service with priced options
  // shows it. Day hire and quoted work have their own terms.
  const showCancellation = detail !== undefined && variants.length > 0;
  const faqs = detail ? buildServiceFaqs(detail) : [];
  const fullDetailsHref = `/catalog/${categorySlug}/${service.slug}`;

  const leaveTo = (href: string) => {
    onClose();
    router.push(href as never);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} accessibilityViewIsModal>
      <View className="flex-1 items-center justify-end">
        <BlurBackdrop onPress={onClose} accessibilityLabel="Close modal backdrop" />
        <View
          className="w-full max-w-xl gap-3.5 rounded-t-3xl border-t border-line bg-surface p-4 shadow-2xl"
          style={{ maxHeight: "85%", paddingBottom: Math.max(16, insets.bottom) }}
        >
          <View className="shrink-0 flex-row items-center justify-between gap-2 border-b border-line pb-3">
            <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
              <View className="size-8 shrink-0 items-center justify-center rounded-xl border border-action-line bg-action-surface">
                <ClipboardList color={COLOR_TOKENS.action} size={16} />
              </View>
              <View className="min-w-0 flex-1">
                <Text numberOfLines={1} className="text-base font-bold leading-tight text-navy-900">
                  {service.name}
                </Text>
                <Text numberOfLines={1} className="text-xs text-text-muted">
                  Available options & pricing
                </Text>
              </View>
            </View>
            <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} className="size-9 shrink-0 items-center justify-center rounded-full">
              <X color={COLOR_TOKENS.textMuted} size={20} />
            </Pressable>
          </View>

          <ScrollView style={{ flexShrink: 1 }} contentContainerClassName="gap-4 pb-2" showsVerticalScrollIndicator={false}>
            <View>
              <View className="mb-2 flex-row items-center justify-between">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Choose Option ({variants.length > 0 ? variants.length : 1})
                </Text>
                {variants.length > 1 ? <Text className="text-[11px] font-medium text-text-muted">Swipe →</Text> : null}
              </View>

              {isLoading ? (
                <View className="flex-row gap-3 overflow-hidden pb-2">
                  {Array.from({ length: 2 }, (_, index) => (
                    <Skeleton key={index} className="h-44 w-[240px] rounded-2xl" />
                  ))}
                </View>
              ) : variants.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={242}
                  decelerationRate="fast"
                  contentContainerStyle={{ gap: 12, paddingTop: 2, paddingBottom: 8 }}
                >
                  {variants.map((variant) => {
                    const variantImg =
                      variant.image_url && variant.image_url.trim() !== "" ? variant.image_url : (fallbackUrls[0] ?? "");
                    const duration = durationLabel(variant);
                    return (
                      <View key={variant.id} className="w-[230px] justify-between rounded-2xl border border-line bg-white p-3.5 shadow-2xs">
                        <View className="gap-2">
                          <View className="flex-row items-start justify-between gap-2">
                            <Thumb uri={variantImg} px={64} radius="rounded-xl" iconKey={service.icon_key} />
                            {duration ? (
                              <View className="flex-row items-center gap-1 rounded-full border border-line/60 bg-surface-sunken px-2 py-0.5">
                                <Clock size={12} color={COLOR_TOKENS.textMuted} />
                                <Text className="text-[10px] font-bold text-text-muted">{duration}</Text>
                              </View>
                            ) : null}
                          </View>
                          <View>
                            <View className="min-h-10 justify-center">
                              <Text numberOfLines={2} className="text-sm font-bold leading-snug text-navy-900">
                                {variant.name}
                              </Text>
                            </View>
                            {addsToServiceCopy(variant.description, service.short_description, detail?.description ?? "") ? (
                              <Text numberOfLines={2} className="mt-1 text-[11px] leading-tight text-text-secondary">
                                {variant.description}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                        <View className="mt-3.5 flex-row items-center justify-between gap-2 border-t border-line/60 pt-2.5">
                          <View className="shrink-0">
                            <Text className="text-[9px] font-bold uppercase tracking-wider text-text-muted">STARTS AT</Text>
                            <Text className="text-base font-extrabold leading-tight tabular-nums text-navy-900">
                              {formatMoney(variant.starting_price.amount_paise)}
                            </Text>
                          </View>
                          <AddToCartButton variantId={variant.id} size="compact" showViewCart={false} />
                        </View>
                      </View>
                    );
                  })}
                </ScrollView>
              ) : (
                <View className="gap-3 rounded-2xl border border-line bg-white p-3.5 shadow-2xs">
                  <View className="flex-row items-start gap-3">
                    <Thumb uri={fallbackUrls[0] ?? ""} px={64} iconKey={service.icon_key} />
                    <View className="min-w-0 flex-1 gap-1">
                      <Text className="text-base font-bold text-navy-900">{service.name}</Text>
                      <Text className="text-xs leading-relaxed text-text-secondary">{service.short_description}</Text>
                    </View>
                  </View>
                  <View className="flex-row items-center justify-between gap-3 border-t border-line/60 pt-2.5">
                    {service.starting_price !== null ? (
                      <View className="min-w-0 flex-1">
                        <Text className="text-[10px] font-bold uppercase tracking-wider text-text-muted">STARTS AT</Text>
                        <Text className="text-base font-extrabold tabular-nums text-navy-900">
                          {formatMoney(service.starting_price.amount_paise)}
                        </Text>
                      </View>
                    ) : null}
                    {service.bookable_variant_id ? (
                      <View className="ml-auto">
                        <AddToCartButton variantId={service.bookable_variant_id} size="compact" showViewCart={false} />
                      </View>
                    ) : null}
                  </View>
                </View>
              )}
            </View>

            {cover.length > 0 ? (
              <View className="rounded-2xl border border-line bg-white p-4 shadow-2xs">
                <PolicyList policies={cover} kinds={COVER_KINDS} />
              </View>
            ) : isLoading ? (
              <Skeleton className="h-24 rounded-2xl" />
            ) : null}

            {/* What the visit needs, the terms, and the common questions, at the website's size. */}
            <FontScaleCap max={1}>
              {/* Our process: the service page's steps, drawn by the same component */}
              {processSteps.length > 0 ? (
                <View>
                  <Text accessibilityRole="header" className={SECTION_HEADING_CLASS}>
                    Our process
                  </Text>
                  <ProcessSteps steps={processSteps} />
                </View>
              ) : null}
              <IconTileGrid title="The professional brings" items={equipment} />
              <IconTileGrid title="Please keep ready" items={keepReady} fallbackIcon="phosphor:check-circle" />
              <PolicyList policies={detail?.policies ?? []} kinds={["GOOD_TO_KNOW"]} />
              {showCancellation ? (
                <CancellationTerms policy={cancellation.data} isLoading={cancellation.isLoading} />
              ) : null}
              <ServiceFaqPreview faqs={faqs} onSeeAll={() => leaveTo(`${fullDetailsHref}?section=questions`)} />
            </FontScaleCap>

            <Pressable
              accessibilityRole="link"
              onPress={() => leaveTo(fullDetailsHref)}
              className="flex-row items-center justify-center gap-1.5 pt-0.5"
            >
              <Text className="shrink text-center text-xs font-bold text-action">View full service details</Text>
              <ArrowRight size={14} color={COLOR_TOKENS.action} />
            </Pressable>
          </ScrollView>

          {totalItems > 0 ? (
            <View className="shrink-0 flex-row items-center justify-between gap-3 border-t border-line pt-3">
              <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                <View className="size-8 shrink-0 items-center justify-center rounded-xl border border-action-line bg-action-surface">
                  <ShoppingBag size={16} color={COLOR_TOKENS.action} />
                </View>
                <View className="min-w-0 flex-1">
                  <Text numberOfLines={1} className="text-xs font-extrabold leading-tight text-navy-900">
                    {totalItems} {totalItems === 1 ? "item" : "items"} added
                  </Text>
                  {totalPrice ? (
                    <Text className="text-[11px] font-bold leading-tight text-text-muted">Subtotal: {totalPrice}</Text>
                  ) : null}
                </View>
              </View>
              <Pressable
                accessibilityRole="link"
                onPress={() => leaveTo("/cart")}
                className="h-9 shrink-0 flex-row items-center gap-1.5 rounded-xl bg-navy-900 px-4"
              >
                <Text className="text-xs font-bold text-white">View Cart</Text>
                <ArrowRight size={14} color={COLOR_TOKENS.surface} />
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function CategoryTileBrowser({
  category,
  services,
  activeTileSlug,
  onRefresh,
  refreshing,
}: {
  category: Category;
  services: readonly ServiceCard[];
  activeTileSlug: string | null;
  onRefresh?: () => Promise<void>;
  refreshing?: boolean;
}) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  // The web's `sm:` (640) and `min-[400px]:` steps.
  const wide = width >= 640;
  const showArrow = width >= 400;
  const [selectedServiceForModal, setSelectedServiceForModal] = useState<ServiceCard | null>(null);
  // Every card's price row is the same width, so one measurement sizes them all.
  const [priceRowWidth, setPriceRowWidth] = useState(0);
  const priceFontPx = wide ? 14 : priceRowWidth > 0 ? priceLineFontPx(priceRowWidth) : 12;
  const tiles = groupByTile(category, services);

  if (tiles.length === 0) {
    return (
      <Text className="rounded-2xl border border-line bg-surface p-6 text-sm leading-6 text-text-secondary">
        Nothing is on sale in {category.name} for your area yet. The catalogue updates as professionals come on board — check back soon.
      </Text>
    );
  }

  const activeTile = (activeTileSlug !== null ? tiles.find((tile) => tile.slug === activeTileSlug) : undefined) ?? tiles[0];
  if (!activeTile) return null;

  return (
    <View style={{ flex: 1, width: "100%", minHeight: 0, flexDirection: "row", gap: wide ? 16 : 8 }}>
      <View className="shrink-0 border-r border-line/80" style={{ width: wide ? 96 : 80, paddingRight: wide ? 12 : 8 }}>
        <ScrollView
          accessibilityLabel={`${category.name} categories`}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingBottom: 64 }}
        >
          {tiles.map((tile) => {
            const isActive = tile.slug === activeTile.slug;
            return (
              <Pressable
                key={tile.slug}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                onPress={() => router.setParams({ tile: tile.slug })}
                className={cn(
                  "relative items-center justify-center gap-1.5 rounded-2xl py-2.5",
                  isActive ? "bg-action-surface" : "bg-surface-hover",
                )}
              >
                {isActive ? <View className="absolute bottom-2 left-0 top-2 w-1 rounded-r bg-signal-500" /> : null}
                <TileGraphic tile={tile} px={wide ? 56 : 48} />
                <RailLabel
                  key={tile.name}
                  name={tile.name}
                  basePx={wide ? 11 : 10}
                  // `pl-1` keeps the name clear of the active tile's 4-wide orange bar.
                  boxClassName="w-full pl-1"
                  className={cn(
                    "text-center font-bold leading-tight",
                    wide ? "text-[11px]" : "text-[10px]",
                    isActive ? "text-signal-700" : "text-navy-900",
                  )}
                />
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        style={{ flex: 1, minWidth: 0 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: 12, paddingBottom: 64, paddingLeft: wide ? 8 : 4 }}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={Boolean(refreshing)}
              onRefresh={onRefresh}
              colors={[COLOR_TOKENS.action]}
              tintColor={COLOR_TOKENS.action}
            />
          ) : undefined
        }
      >
        <View className="shrink-0 flex-row items-baseline justify-between gap-3 border-b border-line/60 pb-1">
          <Text className={cn("min-w-0 flex-1 font-extrabold tracking-tight text-navy-900", wide ? "text-2xl" : "text-lg")}>
            {activeTile.name}
          </Text>
          <Text className={cn("shrink-0 font-semibold text-text-secondary", wide ? "text-sm" : "text-xs")}>
            {activeTile.services.length === 1 ? "1 service" : `${activeTile.services.length} services`}
          </Text>
        </View>

        <View className={wide ? "gap-3" : "gap-2.5"}>
          {activeTile.services.map((service) => {
            const imgUrl = service.cover?.url ?? activeTile.imageUrl;
            const open = () => router.push(serviceHref(service, category.slug) as never);
            return (
              <Pressable
                key={service.id}
                testID={`service-card-${service.slug}`}
                onPress={open}
                className={cn(
                  "flex-row rounded-2xl border border-line/80 bg-white shadow-xs active:scale-[0.99]",
                  wide ? "items-center gap-4 p-4" : "items-start gap-2.5 p-2.5",
                )}
              >
                <Thumb uri={imgUrl} px={wide ? 80 : 64} iconKey={service.icon_key} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Pressable accessibilityRole="link" onPress={open}>
                    <Text className={cn("font-bold leading-snug text-navy-900", wide ? "text-base" : "text-sm")}>{service.name}</Text>
                    <Text numberOfLines={2} className="mt-1 text-xs leading-relaxed text-text-secondary">
                      {service.short_description}
                    </Text>
                  </Pressable>
                  {/* One line beside Add (owner, 4 December 2026): the tighter padding, gap and
                      button give "Starts at ₹12,999" room on a 360dp phone, and the row's width
                      sizes the line on narrower ones. */}
                  <View
                    className={cn("mt-2.5 flex-row items-center justify-between", wide ? "gap-2" : "gap-1.5")}
                    onLayout={(event) => setPriceRowWidth(event.nativeEvent.layout.width)}
                  >
                    <PriceLineText service={service} fontSize={priceFontPx} />
                    <Pressable
                      accessibilityRole="button"
                      hitSlop={8}
                      onPress={(event) => {
                        event?.stopPropagation?.();
                        if (service.request_archetypes.length > 0) {
                          open();
                          return;
                        }
                        setSelectedServiceForModal(service);
                      }}
                      className={cn(
                        "ml-auto h-8 shrink-0 items-center justify-center rounded-lg bg-navy-900 shadow-xs active:scale-95",
                        wide ? "px-3.5" : "px-3",
                      )}
                    >
                      <Text className="text-xs font-bold text-white">Add</Text>
                    </Pressable>
                  </View>
                </View>
                {showArrow ? (
                  <View className="self-center">
                    <ChevronRight size={20} color={COLOR_TOKENS.textMuted} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      {selectedServiceForModal ? (
        <WhatYouCanBookModal
          service={selectedServiceForModal}
          categorySlug={category.slug}
          onClose={() => setSelectedServiceForModal(null)}
        />
      ) : null}
    </View>
  );
}

const REDIRECT_TARGETS: Record<string, string> = {
  "rental-services": "/rentals",
  "rooms-pg-hostel-hotels": "/stays",
  "career-jobs": "/listings",
};

export function CategoryScreen({ categorySlug }: { categorySlug: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isDesktop = useIsDesktop();
  const [selectedServiceForDesktopModal, setSelectedServiceForDesktopModal] = useState<ServiceCard | null>(null);
  const redirectTarget = REDIRECT_TARGETS[categorySlug];

  useEffect(() => {
    if (redirectTarget) {
      router.replace(redirectTarget as never);
    }
  }, [redirectTarget, router]);

  const params = useLocalSearchParams<{ tile?: string | string[] }>();
  const tileValue = oneParam(params.tile);
  const activeTileSlug = tileValue !== "" ? tileValue : null;
  const categories = useCategories();
  const services = useCategoryServices(categorySlug);
  const [refreshing, setRefreshing] = useState(false);

  const retry = () => {
    void categories.refetch();
    void services.refetch();
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([categories.refetch(), services.refetch()]);
    setRefreshing(false);
  };

  if (redirectTarget) return <ListSkeleton />;

  if (categories.isPending) return <ListSkeleton />;
  if (categories.isError) return <CatalogDown onRetry={retry} />;

  const category = (categories.data ?? []).find((item) => item.slug === categorySlug);
  if (!category) return <CatalogMissing />;
  if (services.isError && isNotFound(services.error)) return <CatalogMissing />;
  if (services.isError) return <CatalogDown onRetry={retry} />;

  if (isDesktop) {
    if (services.isPending || services.data == null) {
      return (
        <View className="flex-1 bg-warm-50 p-8">
          <ListSkeleton />
        </View>
      );
    }
    const tiles = groupByTile(category, services.data);
    const activeTile =
      (activeTileSlug !== null ? tiles.find((tile) => tile.slug === activeTileSlug) : undefined) ??
      tiles[0];

    if (!activeTile) return null;

    return (
      <View className="flex-1 bg-warm-50">
        <TileDesktopSplitPane
          category={category}
          tiles={tiles}
          activeTile={activeTile}
          onSelectTile={(slug) => router.setParams({ tile: slug })}
          onOpenAddModal={(service) => setSelectedServiceForDesktopModal(service)}
        />
        {selectedServiceForDesktopModal ? (
          <WhatYouCanBookModal
            service={selectedServiceForDesktopModal}
            categorySlug={category.slug}
            onClose={() => setSelectedServiceForDesktopModal(null)}
          />
        ) : null}
      </View>
    );
  }

  return (
    <View className="bg-canvas" style={{ flex: 1, width: "100%", paddingHorizontal: 8, paddingTop: insets.top + 8, paddingBottom: 4 }}>
      <View className="shrink-0 flex-row items-center gap-1 pb-2">
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Back to home"
          hitSlop={8}
          onPress={() => router.navigate("/" as never)}
          className="min-h-9 flex-row items-center gap-1"
        >
          <ChevronLeft size={16} color={PALETTE.signal[700]} strokeWidth={2.5} />
          <Text className="text-xs font-bold text-signal-700">Home</Text>
        </Pressable>
        <Text numberOfLines={1} className="min-w-0 flex-1 px-1 text-[19px] font-extrabold tracking-tight text-text">
          {category.name}
        </Text>
      </View>
      <View style={{ flex: 1, width: "100%", minHeight: 0 }}>
        {services.isPending || services.data == null ? (
          <ListSkeleton />
        ) : (
          <CategoryTileBrowser
            category={category}
            services={services.data}
            activeTileSlug={activeTileSlug}
            onRefresh={onRefresh}
            refreshing={refreshing}
          />
        )}
      </View>
    </View>
  );
}
