// Ported from frontend/apps/customer/app/(shop)/catalog/[category]/[service]/page.tsx
import { ApiRequestError } from "@vsolve/api-client";
import { COLOR_TOKENS, Button, ErrorState, Skeleton, Text, cn, formatMoney } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useAddCartItem, useCart, useRemoveCartItem, useUpdateCartItem } from "@/features/checkout/queries";
import {
  useCategories,
  useCategoryServices,
  usePromoBanners,
  useServiceDetail,
  type ServiceCard,
  type ServiceDetail,
} from "@/features/catalog/client-queries";
import { PromoBanners } from "@/features/catalog/view/promo-banners";
import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { ServiceIcon } from "@/features/catalog/icon-catalogue/service-icon-view";
import { recordViewed } from "@/features/catalog/recently-viewed";
import { isServiceCoverUrl } from "@/features/catalog/service-cover";
import { serviceHref } from "@/features/catalog/service-href";
import { AddToCartButton } from "@/features/catalog/view/add-to-cart-button";
import { CentredDialog } from "@/features/catalog/view/centred-dialog";
import { FitOutServicePicker } from "@/features/catalog/view/fit-out-picker";
import { ProcessSteps } from "@/features/catalog/view/process-steps";
import { CancellationTerms } from "@/features/catalog/view/cancellation-terms";
import { IconTileGrid } from "@/features/catalog/view/icon-tile-grid";
import {
  COVER_KINDS,
  coverPolicies,
  hasPleaseNote,
  keepReadyItems,
  serviceEquipment,
} from "@/features/catalog/service-prep";
import { useCancellationPolicy } from "@/features/legal/queries";
import {
  ServiceAssurance,
  ServiceFaqSection,
  ServiceOfferBanner,
  ServiceOptionDifferences,
  ServiceProfessionals,
} from "@/features/catalog/view/service-detail-sections";
import { categoryHeadline } from "@/features/catalog/tile-desktop-rating";
import { buildServiceFaqs } from "@/features/catalog/service-faqs";
import { addsToServiceCopy, durationLabel } from "@/features/catalog/service-facts";
import { useIsLargeDesktop } from "@/lib/responsive";
import { bookCrewHref } from "@/lib/routes";
import { SITE_COLORS } from "@/lib/site-colors";

const A3_TIME_BLOCK = "A3_TIME_BLOCK";
const FIT_OUT_PICKER_SERVICE = "interior-fit-out-project";

const ACTION = COLOR_TOKENS.action;
const NAVY = COLOR_TOKENS.text;
const MUTED = COLOR_TOKENS.textSecondary;
const SUCCESS = COLOR_TOKENS.success;
const DANGER = COLOR_TOKENS.danger;

function oneParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 404;
}

function StrokeIcon({
  d,
  size = 18,
  color = ACTION,
  strokeWidth = 2,
  viewBox = "0 0 24 24",
}: {
  d: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
  viewBox?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox={viewBox} fill="none">
      <Path d={d} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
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

function ServiceSkeleton() {
  return (
    <View className="mx-auto w-full max-w-[1216px] gap-4 px-4 pt-4 sm:px-6 lg:px-8">
      <Skeleton className="h-10 w-40 rounded-full" />
      <Skeleton className="h-4 w-2/3" />
      <View className="mt-4 flex-col gap-8 md:flex-row">
        <Skeleton className="aspect-[4/3] flex-1 rounded-[1.25rem]" />
        <View className="flex-1 gap-4">
          <Skeleton className="h-8 w-4/5" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-48 w-full rounded-[1rem]" />
        </View>
      </View>
    </View>
  );
}

function PrimaryLink({ label, href, arrow = false }: { label: string; href: string; arrow?: boolean }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(href as never)}
      className="h-[3.25rem] w-full flex-row items-center justify-center rounded-md bg-action px-6 shadow-sm active:scale-[0.98]"
    >
      <Text className="text-[0.95rem] font-bold leading-normal text-white">{label}</Text>
      {arrow ? <Text className="ml-2 text-[0.95rem] font-bold leading-normal text-white">→</Text> : null}
    </Pressable>
  );
}

function SecondaryLink({ label, href }: { label: string; href: string }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(href as never)}
      className="h-[3.25rem] w-full flex-row items-center justify-center rounded-md border-2 border-line bg-transparent px-6 active:scale-[0.98]"
    >
      <Text className="text-[0.95rem] font-bold leading-normal text-navy-900">{label}</Text>
    </Pressable>
  );
}

function Breadcrumbs({ trail }: { trail: { label: string; href: string }[] }) {
  const router = useRouter();
  return (
    <View accessibilityLabel="Breadcrumb" className="flex-row flex-wrap items-center gap-1">
      {trail.map((crumb, index) => {
        const isCurrent = index === trail.length - 1;
        return (
          <View key={crumb.href} className="flex-row items-center gap-1">
            {index > 0 ? <Text className="text-sm text-text-muted">/</Text> : null}
            {isCurrent ? (
              <Text className="text-sm font-medium text-text">{crumb.label}</Text>
            ) : (
              <Pressable accessibilityRole="link" onPress={() => router.push(crumb.href as never)}>
                <Text className="text-sm text-text-secondary hover:underline">{crumb.label}</Text>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}

const POLICY_GROUPS = [
  { kind: "INCLUDED", heading: "What's included", color: SUCCESS },
  { kind: "EXCLUDED", heading: "Not included", color: DANGER },
  // Renamed from "Good to know" (20 December 2026), in the theme's info colour as on the website.
  { kind: "GOOD_TO_KNOW", heading: "Please note", color: COLOR_TOKENS.info },
] as const;

/** The kinds `PolicyList` can show. `PROCESS`, `CUSTOMER_PROVIDES` and `FAQ` have their own sections. */
export type PolicyListKind = (typeof POLICY_GROUPS)[number]["kind"];

const ALL_POLICY_KINDS: readonly PolicyListKind[] = POLICY_GROUPS.map((group) => group.kind);

function PolicyMark({ kind }: { kind: (typeof POLICY_GROUPS)[number]["kind"] }) {
  const color = POLICY_GROUPS.find((group) => group.kind === kind)?.color ?? MUTED;
  if (kind === "INCLUDED") {
    return (
      <Svg width={16} height={16} viewBox="0 0 16 16">
        <Path fill={color} d="M13.3 4.3a1 1 0 010 1.4l-6 6a1 1 0 01-1.4 0l-3-3a1 1 0 011.4-1.4L6.6 9.6l5.3-5.3a1 1 0 011.4 0z" />
      </Svg>
    );
  }
  if (kind === "EXCLUDED") {
    return (
      <Svg width={16} height={16} viewBox="0 0 16 16">
        <Path fill={color} d="M4.3 4.3a1 1 0 011.4 0L8 6.6l2.3-2.3a1 1 0 111.4 1.4L9.4 8l2.3 2.3a1 1 0 01-1.4 1.4L8 9.4l-2.3 2.3a1 1 0 01-1.4-1.4L6.6 8 4.3 5.7a1 1 0 010-1.4z" />
      </Svg>
    );
  }
  return (
    <Svg width={16} height={16} viewBox="0 0 16 16">
      <Path
        fill={color}
        fillRule="evenodd"
        d="M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM8 4a.9.9 0 110 1.8A.9.9 0 018 4zm0 3.2a.75.75 0 01.75.75v3.3a.75.75 0 01-1.5 0v-3.3A.75.75 0 018 7.2z"
        clipRule="evenodd"
      />
    </Svg>
  );
}

/**
 * `kinds` picks which groups this instance shows, so a screen can put "What's included" and
 * "Not included" in one card and "Please note" on its own further down. Defaults to all three.
 */
export function PolicyList({
  policies,
  kinds = ALL_POLICY_KINDS,
}: {
  policies: ServiceDetail["policies"];
  kinds?: readonly PolicyListKind[];
}) {
  const { width } = useWindowDimensions();
  const groups = POLICY_GROUPS.filter((group) => kinds.includes(group.kind))
    .map((group) => ({
      ...group,
      items: policies
        .filter(
          (policy) => policy.kind === group.kind && !/(?:warranty|guarantee|workmanship)/i.test(policy.text),
        )
        .sort((a, b) => a.display_order - b.display_order),
    }))
    .filter((group) => group.items.length > 0);
  if (groups.length === 0) return null;

  return (
    <View className="gap-6">
      {inRows(groups, width >= 640 && groups.length > 1 ? 2 : 1).map((row, rowIndex, rows) => (
        <View key={row[0]!.kind} className="flex-row gap-6">
          {row.map((group) => (
            <View key={group.kind} className="min-w-0 flex-1">
              <Text className="text-sm font-bold uppercase tracking-[0.08em] text-text-secondary">
                {group.heading}
              </Text>
              <View className="mt-3 gap-2">
                {group.items.map((policy) => (
                  <View key={policy.id} className="flex-row items-start gap-2">
                    <View className="mt-0.5">
                      <PolicyMark kind={group.kind} />
                    </View>
                    <Text className="flex-1 text-sm text-text">{policy.text}</Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
          {/* An odd last group keeps its column width. */}
          {rowIndex === rows.length - 1 && width >= 640 && groups.length > 1 && row.length < 2 ? (
            <View className="flex-1" />
          ) : null}
        </View>
      ))}
    </View>
  );
}

/** `items` split into rows of `columns`, for the grids the website draws. */
function inRows<T>(items: readonly T[], columns: number): T[][] {
  const rows: T[][] = [];
  for (let start = 0; start < items.length; start += columns) rows.push(items.slice(start, start + columns));
  return rows;
}

function VariantList({
  variants,
  serviceCoverUrl,
  serviceIconKey,
  serviceCopy = [],
}: {
  variants: ServiceDetail["variants"];
  serviceCoverUrl?: string | null;
  serviceIconKey?: string;
  serviceCopy?: string[];
}) {
  return (
    <View className="gap-3.5 py-1">
      {variants.map((variant) => {
        const rawVariantImg =
          variant.image_url && variant.image_url.trim() !== ""
            ? variant.image_url
            : (serviceCoverUrl ?? "");
        const variantImg = resolveImageUrl(rawVariantImg);
        const duration = durationLabel(variant);

        return (
          <View
            key={variant.id}
            className="justify-between gap-3.5 rounded-xl border border-line/60 bg-site-page p-3.5 sm:flex-row sm:items-center sm:p-4"
          >
            <View className="min-w-0 flex-row items-start gap-3 sm:flex-1">
              <View className="size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line/50 bg-white sm:size-16">
                {variantImg ? (
                  <Image
                    source={{ uri: variantImg }}
                    accessibilityLabel={variant.name}
                    contentFit={isServiceCoverUrl(variantImg) ? "contain" : "cover"}
                    style={
                      isServiceCoverUrl(variantImg)
                        ? { width: "80%", height: "80%" }
                        : { width: "100%", height: "100%" }
                    }
                  />
                ) : (
                  <ServiceIcon iconKey={serviceIconKey} size={28} color={NAVY} strokeWidth={1.8} />
                )}
              </View>

              <View className="min-w-0 flex-1">
                <Text numberOfLines={1} className="text-sm font-bold leading-snug text-navy-900 sm:text-base">
                  {variant.name}
                </Text>
                {addsToServiceCopy(variant.description, ...serviceCopy) ? (
                  <Text numberOfLines={2} className="mt-1 text-xs leading-relaxed text-text-secondary">
                    {variant.description}
                  </Text>
                ) : null}
                {duration ? (
                  <View className="mt-1.5 flex-row items-center gap-1">
                    <Svg viewBox="0 0 20 20" width={14} height={14} fill="none">
                      <Circle cx="10" cy="10" r="7.25" stroke={COLOR_TOKENS.textMuted} strokeWidth={1.6} />
                      <Path
                        d="M10 6v4.25l2.5 1.5"
                        stroke={COLOR_TOKENS.textMuted}
                        strokeWidth={1.6}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </Svg>
                    <Text className="text-[0.75rem] leading-normal text-text-muted">{duration}</Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View className="shrink-0 flex-row items-center justify-between gap-2 border-t border-line/40 pt-2.5 sm:flex-col sm:items-end sm:justify-start sm:border-t-0 sm:pt-0">
              <View className="min-w-0 sm:items-end">
                <Text className="text-[0.6rem] font-bold uppercase leading-normal tracking-wider text-text-muted">
                  Starts at
                </Text>
                <Text className="text-sm font-bold tabular-nums text-navy-900 sm:text-base">
                  {formatMoney(variant.starting_price.amount_paise)}
                </Text>
              </View>
              <View className="shrink-0 sm:mt-1">
                <AddToCartButton variantId={variant.id} size="compact" showViewCart={false} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function PlusIcon() {
  return (
    <Svg viewBox="0 0 20 20" width={16} height={16} fill="none">
      <Path d="M10 4v12m-6-6h12" stroke={COLOR_TOKENS.white} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function RelatedServiceCard({
  service,
  categorySlug,
  index = 1,
}: {
  service: ServiceCard;
  categorySlug: string;
  index?: number;
}) {
  const router = useRouter();
  const isPopular = index === 1;
  const cartQuery = useCart();
  const addItem = useAddCartItem();
  const updateItem = useUpdateCartItem();
  const removeItem = useRemoveCartItem();
  const cart = cartQuery.data;
  const cartItem = cart?.items.find((item) => item.variant_id === service.bookable_variant_id);
  const cartUnavailable = cartQuery.isLoading || cart === undefined;
  const open = () => router.push(serviceHref(service, categorySlug) as never);

  const changeQuantity = (delta: number) => {
    if (!cart || !cartItem) return;
    if (delta < 0 && cartItem.quantity <= 1) {
      if (removeItem.isPending || updateItem.isPending) return;
      removeItem.mutate({
        expectedCartVersion: cart.version,
        expectedItemVersion: cartItem.version,
        itemId: cartItem.id,
      });
      return;
    }
    if (updateItem.isPending) return;
    updateItem.mutate({
      expectedCartVersion: cart.version,
      expectedItemVersion: cartItem.version,
      itemId: cartItem.id,
      quantity: cartItem.quantity + delta,
    });
  };

  const action = cartItem ? (
    <View className="h-8 flex-row items-center overflow-hidden rounded-full border border-action bg-white">
      <Pressable
        accessibilityRole="button"
        onPress={() => changeQuantity(-1)}
        disabled={updateItem.isPending || removeItem.isPending}
        className="h-full items-center justify-center px-3.5 disabled:opacity-50"
      >
        <Text className="text-base font-extrabold text-action">-</Text>
      </Pressable>
      <Text className="min-w-[20px] px-2 text-center text-xs font-black text-navy-900">{cartItem.quantity}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => changeQuantity(1)}
        disabled={updateItem.isPending}
        className="h-full items-center justify-center px-3.5 disabled:opacity-50"
      >
        <Text className="text-base font-extrabold text-action">+</Text>
      </Pressable>
    </View>
  ) : service.bookable_variant_id ? (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        if (addItem.isPending || cartUnavailable || !cart || !service.bookable_variant_id) return;
        addItem.mutate({
          expectedCartVersion: cart.version,
          variantId: service.bookable_variant_id,
          quantity: 1,
        });
      }}
      disabled={addItem.isPending || cartUnavailable}
      className="min-h-8 flex-row items-center justify-center rounded-full bg-action px-5 shadow-sm active:scale-95 disabled:opacity-50"
    >
      <Text className="text-xs font-bold text-white">{addItem.isPending ? "Adding..." : "Add"}</Text>
      {!addItem.isPending && (
        <View className="ml-1.5">
          <PlusIcon />
        </View>
      )}
    </Pressable>
  ) : (
    <View className="h-8 flex-row items-center justify-center rounded-full bg-action px-5 shadow-sm">
      <Text className="text-xs font-bold text-white">Add</Text>
      <View className="ml-1.5">
        <PlusIcon />
      </View>
    </View>
  );

  const imageUrl = resolveImageUrl(service.cover?.url);
  // Cut-out artwork is shown whole on the card; photographs fill it.
  const isCoverIcon = imageUrl
    ? isServiceCoverUrl(imageUrl) || imageUrl.includes("/catalog/tiles/")
    : false;
  const description =
    service.short_description ||
    "Complete service carried out at your address by a verified professional.";

  return (
    <View className="flex-1 overflow-hidden rounded-card border border-transparent bg-white shadow-sm">
      <Pressable accessibilityRole="link" onPress={open}>
        <View
          className={cn("w-full overflow-hidden bg-warm-100", isCoverIcon && "p-4")}
          style={{ aspectRatio: 16 / 10 }}
        >
          {imageUrl ? (
            <Image
              source={{ uri: imageUrl }}
              accessibilityLabel={service.cover?.alt_text || service.name}
              contentFit={isCoverIcon ? "contain" : "cover"}
              style={{ width: "100%", height: "100%" }}
            />
          ) : (
            <View className="size-full items-center justify-center bg-surface-sunken">
              <ServiceIcon iconKey={service.icon_key} size={40} color={MUTED} strokeWidth={1.8} />
            </View>
          )}
        </View>

        <View className="p-5 pb-0 md:p-6">
          <View className="mb-2 flex-row items-start justify-between gap-3">
            <Text className="flex-1 text-[1.15rem] font-bold leading-snug text-navy-900">
              {service.name}
            </Text>
            {isPopular ? (
              <View className="shrink-0 rounded-full bg-site-tint px-2.5 py-0.5">
                <Text className="text-[0.65rem] font-bold leading-normal tracking-wide text-action">Popular</Text>
              </View>
            ) : null}
          </View>
          <Text numberOfLines={3} className="mt-2 text-[0.925rem] leading-relaxed text-text-secondary">
            {description}
          </Text>
        </View>
      </Pressable>

      {/* A tap beside the price opens the service too, as the website's whole card does. */}
      <Pressable accessible={false} onPress={open} className="flex-1 justify-end p-5 pt-4 md:p-6">
        <View className="flex-row items-end justify-between gap-3 border-t border-line/50 pt-5">
          {service.starting_price !== null ? (
            <View className="min-w-0">
              <Text className="text-[0.65rem] font-bold uppercase leading-normal tracking-wider text-text-muted">
                Starts at
              </Text>
              <Text className="mt-1 text-lg font-extrabold tabular-nums text-navy-900">
                {formatMoney(service.starting_price.amount_paise)}
              </Text>
            </View>
          ) : null}
          {action}
        </View>
      </Pressable>
    </View>
  );
}

/** A phone card's width and the gap after it: the website's `w-[280px]` and `gap-4`. */
const RELATED_CARD = 280;
const RELATED_GAP = 16;

/**
 * The related cards as the website lays them out: a sideways row that snaps card by card below
 * 640px, a two-column grid up to 1024px, and three across above that.
 */
function RelatedServiceList({ services, categorySlug }: { services: ServiceCard[]; categorySlug: string }) {
  const { width } = useWindowDimensions();

  if (width < 640) {
    return (
      <ScrollView
        horizontal
        testID="related-services-row"
        showsHorizontalScrollIndicator={false}
        snapToInterval={RELATED_CARD + RELATED_GAP}
        decelerationRate="fast"
        // The row runs to both screen edges, and the first card rests against the left one.
        className="-mx-4 web:snap-x web:snap-mandatory"
        contentContainerClassName="gap-4 pb-4 pr-4"
      >
        {services.map((related, index) => (
          <View key={related.id} style={{ width: RELATED_CARD }} className="web:snap-start">
            <RelatedServiceCard service={related} categorySlug={categorySlug} index={index + 1} />
          </View>
        ))}
      </ScrollView>
    );
  }

  const columns = width >= 1024 ? 3 : 2;
  return (
    <View testID="related-services-grid" className="gap-4 pb-4">
      {inRows(services, columns).map((row, rowIndex) => (
        <View key={row[0]!.id} className="flex-row gap-4">
          {row.map((related, index) => (
            <View key={related.id} className="min-w-0 flex-1">
              <RelatedServiceCard
                service={related}
                categorySlug={categorySlug}
                index={rowIndex * columns + index + 1}
              />
            </View>
          ))}
          {Array.from({ length: columns - row.length }, (_, spacer) => (
            <View key={spacer} className="flex-1" />
          ))}
        </View>
      ))}
    </View>
  );
}

/** How many of this service's options are in the cart, all options together. */
function useQuantityInCart(variants: readonly { id: string }[] | undefined): number {
  const cart = useCart().data;
  if (!variants || !cart) return 0;
  const variantIds = new Set(variants.map((v) => v.id));
  return cart.items
    .filter((item) => variantIds.has(item.variant_id))
    .reduce((sum, item) => sum + item.quantity, 0);
}

/**
 * A service's options, each with its own Add, in a dialog, as on the website. The service page opens it from
 * "Add to Cart"; the cart opens it from a suggestion's "Choose an option", so the customer picks
 * the option without leaving the cart. It reads the service itself (the service page already has
 * it cached), so the cart only needs the slug.
 *
 * `onViewCart` replaces opening /cart: on the cart itself, "View Cart" just closes the dialog.
 */
export function ServiceVariantSheet({
  serviceSlug,
  serviceName,
  open,
  onOpenChange,
  onViewCart,
}: {
  serviceSlug: string;
  serviceName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onViewCart?: () => void;
}) {
  const router = useRouter();
  const detail = useServiceDetail(serviceSlug, open);
  const service = detail.data;
  const totalQuantity = useQuantityInCart(service?.variants);

  const viewCart = () => {
    onOpenChange(false);
    if (onViewCart) onViewCart();
    else router.push("/cart" as never);
  };

  return (
    <CentredDialog
      open={open}
      onOpenChange={onOpenChange}
      title="What you can book"
      description={service?.name ?? serviceName}
      footer={
        <View className="w-full flex-row items-center justify-between gap-3">
          {totalQuantity > 0 ? (
            <Pressable accessibilityRole="link" onPress={viewCart}>
              <Text className="text-xs font-bold text-action">View Cart ({totalQuantity}) →</Text>
            </Pressable>
          ) : (
            <Text className="shrink text-xs text-text-muted">Prices confirmed before payment</Text>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpenChange(false)}
            className="rounded-xl bg-navy-900 px-5 py-2.5 active:scale-[0.98]"
          >
            <Text className="text-xs font-bold text-white">Done</Text>
          </Pressable>
        </View>
      }
    >
      {service ? (
        <VariantList
          variants={service.variants}
          serviceCoverUrl={service.cover?.url}
          serviceIconKey={service.icon_key}
          serviceCopy={[service.short_description, service.description ?? ""]}
        />
      ) : detail.isError ? (
        <ErrorState
          title="We could not load our services"
          message="This is a problem on our side, not yours. Nothing has been booked or charged."
          actionLabel="Try again"
          onAction={() => void detail.refetch()}
        />
      ) : (
        <View className="mt-4 gap-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </View>
      )}
    </CentredDialog>
  );
}

function ServiceVariantModal({ service }: { service: ServiceDetail }) {
  const [open, setOpen] = useState(false);
  const totalQuantity = useQuantityInCart(service.variants);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        className="min-h-11 w-full flex-row items-center justify-center rounded-xl bg-navy-900 px-6 shadow-xs active:scale-[0.98]"
      >
        {totalQuantity > 0 ? (
          <View className="mr-1.5">
            <Svg viewBox="0 0 20 20" width={16} height={16} fill={SITE_COLORS.check}>
              <Path
                fillRule="evenodd"
                d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
                clipRule="evenodd"
              />
            </Svg>
          </View>
        ) : null}
        <Text className="text-sm font-bold text-white">
          {totalQuantity > 0 ? `${totalQuantity} added • Change` : "Add to Cart"}
        </Text>
      </Pressable>

      <ServiceVariantSheet
        serviceSlug={service.slug}
        serviceName={service.name}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

function BookingActions({ service }: { service: ServiceDetail }) {
  if (service.slug === FIT_OUT_PICKER_SERVICE) {
    return <FitOutServicePicker serviceSlug={service.slug} />;
  }
  return (
    <View className="gap-3">
      {service.request_archetypes.includes(A3_TIME_BLOCK) ? (
        // Book a crew only. No "Get quotes instead": partners have no crew quote form yet, so a
        // crew quote request reaches nobody who can answer it (owner, 1 Dec 2026).
        <PrimaryLink label="Book a crew" href={bookCrewHref(service.slug)} arrow />
      ) :service.request_archetypes.length > 0 && service.bookable_variant_id ? (
        <>
          <PrimaryLink label="Book at the fixed price" href={`/book/${service.slug}`} arrow />
          <SecondaryLink label="Get a free quote after a site visit" href={`/requests/new/${service.slug}`} />
        </>
      ) : service.request_archetypes.length > 0 ? (
        <PrimaryLink label="Tell us what you need" href={`/requests/new/${service.slug}`} arrow />
      ) : service.variants.length > 1 ? (
        <ServiceVariantModal service={service} />
      ) : service.bookable_variant_id ? (
        <AddToCartButton variantId={service.bookable_variant_id} />
      ) : null}
    </View>
  );
}

export function ServiceScreen({ serviceSlug }: { serviceSlug: string }) {
  // The website puts the photo beside the booking card from 1024px, not before.
  const isWide = useIsLargeDesktop();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string | string[]; section?: string | string[] }>();
  const categorySlug = oneParam(params.category);
  // The sheet's "See all questions" opens the page at its questions (the website's `#questions`).
  const openAtQuestions = oneParam(params.section) === "questions";
  const detail = useServiceDetail(serviceSlug);
  const categories = useCategories();
  const services = useCategoryServices(categorySlug.length > 0 ? categorySlug : null);
  const cancellationPolicy = useCancellationPolicy();
  const viewed = detail.data;
  const viewedCategory = viewed?.category_slug;
  const promoBannersQuery = usePromoBanners(categorySlug.length > 0 ? categorySlug : (viewedCategory ?? null));

  const scrollViewRef = useRef<any>(null);
  const [faqOffsetY, setFaqOffsetY] = useState<number>(0);
  const scrolledToQuestions = useRef(false);

  useEffect(() => {
    if (!openAtQuestions || scrolledToQuestions.current || faqOffsetY <= 0 || !scrollViewRef.current) return;
    scrolledToQuestions.current = true;
    scrollViewRef.current.scrollTo({ y: faqOffsetY - 20, animated: true });
  }, [openAtQuestions, faqOffsetY]);

  useEffect(() => {
    if (!viewed || !viewedCategory) return;
    void recordViewed({
      slug: viewed.slug,
      name: viewed.name,
      href: `/catalog/${viewedCategory}/${viewed.slug}`,
    });
  }, [viewed, viewedCategory]);

  const [refreshing, setRefreshing] = useState(false);

  const retry = () => {
    void detail.refetch();
    void categories.refetch();
    void services.refetch();
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([detail.refetch(), categories.refetch(), services.refetch()]);
    setRefreshing(false);
  };

  const servicesPending = categorySlug.length > 0 && services.isPending;
  if (detail.isPending || categories.isPending || servicesPending) return <ServiceSkeleton />;

  const missing =
    (detail.isError && isNotFound(detail.error)) ||
    !detail.data ||
    (services.isError && isNotFound(services.error)) ||
    (categorySlug.length > 0 && detail.data.category_slug !== categorySlug);
  const failed =
    (detail.isError && !isNotFound(detail.error)) ||
    categories.isError ||
    (services.isError && !isNotFound(services.error));

  if (failed) return <CatalogDown onRetry={retry} />;
  if (missing || !detail.data) return <CatalogMissing />;

  const service = detail.data;
  const category = (categories.data ?? []).find((item) => item.slug === service.category_slug);
  if (!category) return <CatalogMissing />;

  const relatedServices = (services.data ?? [])
    .filter((item) => item.slug !== service.slug)
    .sort((left, right) => {
      const leftSame = left.subcategory_slug === service.subcategory_slug;
      const rightSame = right.subcategory_slug === service.subcategory_slug;
      if (leftSame && !rightSame) return -1;
      if (!leftSame && rightSame) return 1;
      return 0;
    })
    .slice(0, 3);

  const processSteps = service.policies.filter((policy) => policy.kind === "PROCESS");
  const cover = coverPolicies(service.policies);
  const equipment = serviceEquipment(service.variants);
  const keepReady = keepReadyItems(service.policies);
  const pleaseNote = hasPleaseNote(service.policies);
  // The ladder is the priced-visit policy: only a service with priced options shows it. A failed
  // read hides the section rather than quoting a remembered fee.
  const showCancellation =
    service.variants.length > 0 &&
    (cancellationPolicy.isLoading || (cancellationPolicy.data?.bands.length ?? 0) > 0);
  const hasVisitDetails = equipment.length > 0 || keepReady.length > 0 || pleaseNote || showCancellation;
  const showDescription = addsToServiceCopy(service.description ?? "", service.short_description);
  const faqs = buildServiceFaqs(service);
  const durations = service.variants.map(durationLabel).filter((label): label is string => label !== null);
  const highlights = [
    service.variants.length > 1 ? `${service.variants.length} options` : null,
    durations.length === service.variants.length && new Set(durations).size === 1 ? durations[0] : null,
  ].filter((item): item is string => item !== null && item !== undefined);

  const coverUrl = resolveImageUrl(
    service.cover?.url || service.variants.find((variant) => Boolean(variant.image_url))?.image_url || null,
  );

  const scrollToFaqs = () => {
    if (faqOffsetY > 0 && scrollViewRef.current) {
      scrollViewRef.current.scrollTo({ y: faqOffsetY - 20, animated: true });
    }
  };

  return (
    <ScrollView
      ref={scrollViewRef}
      className="flex-1 bg-site-page"
      contentContainerClassName="pb-16 pt-4"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
      }
    >
      <View className="mx-auto w-full max-w-[1216px] px-4 sm:px-6 lg:px-8">
        {/* Back Button */}
        <View className="mb-6">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Back to ${category.name}`}
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.push(`/catalog/${categorySlug || category.slug}?tile=${service.subcategory_slug}` as never);
              }
            }}
            className="flex-row items-center gap-2 self-start rounded-full border border-warm-200 bg-white px-4 py-2.5 shadow-2xs active:bg-surface-hover"
          >
            <Svg viewBox="0 0 20 20" width={14} height={14} fill={NAVY} style={{ transform: [{ rotate: "180deg" }] }}>
              <Path
                fillRule="evenodd"
                d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
                clipRule="evenodd"
              />
            </Svg>
            <Text className="text-xs font-black text-navy-900">Back to {category.name}</Text>
          </Pressable>
        </View>

        {/* Breadcrumbs */}
        <Breadcrumbs
          trail={[
            { label: "Services", href: "/catalog" },
            { label: category.name, href: `/catalog/${category.slug}?tile=${service.subcategory_slug}` },
            { label: service.name, href: `/catalog/${categorySlug || category.slug}/${service.slug}` },
          ]}
        />

        {/* Top Hero Section */}
        <View className={isWide ? "mt-8 flex-row items-stretch gap-12" : "mt-8 gap-8"}>
          {/* Left: Featured Image */}
          <View className={isWide ? "min-w-0" : "w-full"} style={isWide ? { flex: 7 } : undefined}>
            <View
              className="relative aspect-[4/3] w-full overflow-hidden rounded-[1.25rem] bg-surface-sunken shadow-sm"
              style={{ aspectRatio: 4 / 3 }}
            >
              {coverUrl ? (
                <Image
                  source={{ uri: coverUrl }}
                  contentFit="cover"
                  accessibilityLabel={service.cover?.alt_text || service.name}
                  style={{ width: "100%", height: "100%" }}
                />
              ) : null}
            </View>
          </View>

          {/* Right: Title, Badges & Booking Action Card */}
          <View className={isWide ? "min-w-0 justify-between" : "w-full"} style={isWide ? { flex: 5 } : undefined}>
            <View>
              <Text className="text-[1.85rem] font-bold leading-tight text-navy-900 sm:text-[2.1rem]">
                {service.name}
              </Text>
              <Text className="mt-2.5 text-[0.95rem] leading-relaxed text-text-secondary">
                {service.short_description}
              </Text>

              {/* Highlights Chips */}
              {highlights.length > 0 ? (
                <View className="mt-3.5 flex-row flex-wrap gap-2">
                  {highlights.map((item) => (
                    <View
                      key={item}
                      className="flex-row items-center gap-1.5 rounded-full border border-line/70 bg-white px-3 py-1"
                    >
                      <Svg viewBox="0 0 20 20" width={14} height={14} fill={ACTION}>
                        <Path
                          fillRule="evenodd"
                          d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
                          clipRule="evenodd"
                        />
                      </Svg>
                      <Text className="text-[0.8rem] font-semibold leading-normal text-navy-900">{item}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            {/* Price & Action Card */}
            <View className="mt-5 rounded-2xl border border-transparent bg-white p-5 shadow-sm sm:p-6">
              {service.starting_price !== null ? (
                <>
                  <Text className="text-[0.68rem] font-bold uppercase leading-normal tracking-wider text-text-muted">Starts at</Text>
                  <Text className="mt-1 text-2xl font-bold tabular-nums text-navy-900">
                    {formatMoney(service.starting_price.amount_paise)}
                  </Text>
                  <Text className="mt-2.5 text-[0.85rem] leading-relaxed text-text-secondary">
                    The exact price is confirmed before you pay, once you have told us what the job involves.
                  </Text>
                </>
              ) : service.request_archetypes.includes(A3_TIME_BLOCK) ? (
                <Text className="text-[0.85rem] leading-relaxed text-text-secondary">
                  Booked at our published day rate. You see the full price before you book, and nothing is charged
                  until a supervisor accepts.
                </Text>
              ) : (
                <Text className="text-[0.85rem] leading-relaxed text-text-secondary">
                  This work is priced per job. Tell us what you need and verified professionals will send you their own
                  quotes — describing the job costs nothing.
                </Text>
              )}

              <View className="mt-4 sm:mt-5">
                <BookingActions service={service} />
              </View>

              <View className="mt-4 sm:mt-5 flex-row items-center justify-between gap-4 border-t border-line/60 pt-3.5 sm:pt-4">
                <View className="flex-row items-center gap-2.5">
                  <StrokeIcon d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" size={18} />
                  <Text className="text-sm font-medium text-text-secondary">Vetted Pros</Text>
                </View>
                <View className="flex-row items-center gap-2.5">
                  <StrokeIcon
                    d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"
                    size={18}
                  />
                  <Text className="text-sm font-medium text-text-secondary">ID Verified</Text>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* Promo Banners & Coin Offers */}
        <PromoBanners banners={promoBannersQuery.data ?? []} fallbackImageUrl={category.image_url} />
        <ServiceOfferBanner imageUrl={category.image_url} />

        {/* Know the Difference */}
        <ServiceOptionDifferences service={service} />

        {/* About this service */}
        {showDescription ? (
          <View className="mt-8 rounded-[1rem] bg-white p-4 sm:p-6 md:p-8 shadow-sm">
            <Text className="text-[1.15rem] font-bold leading-normal text-navy-900">About this service</Text>
            <Text className="mt-3 text-[0.95rem] leading-relaxed text-text-secondary">
              {service.description}
            </Text>
          </View>
        ) : null}

        {/* V Solve Assurance */}
        <ServiceAssurance service={service} onOpenFaq={scrollToFaqs} />

        {/* Related Services */}
        {relatedServices.length > 0 ? (
          <View className="mt-16">
            <View className="mb-6 flex-row items-center justify-between gap-3">
              <View className="min-w-0 flex-1 flex-row items-center gap-3">
                <Text
                  numberOfLines={1}
                  className="shrink text-[1.35rem] font-bold leading-normal tracking-tight text-navy-900 sm:text-[1.5rem]"
                >
                  Related Services
                </Text>
                <View className="h-px flex-1 bg-line/60" />
              </View>
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push(`/catalog/${category.slug}?tile=${service.subcategory_slug}` as never)}
                className="shrink-0 flex-row items-center gap-1 rounded-lg px-2 py-1 active:bg-site-tint sm:px-2.5"
              >
                <Text className="text-xs font-semibold text-action sm:text-sm">
                  {width >= 640 ? `View all ${categoryHeadline(category.name)} services` : "View all"}
                </Text>
                <Text className="text-xs font-semibold text-action sm:text-sm">→</Text>
              </Pressable>
            </View>
            <RelatedServiceList services={relatedServices} categorySlug={category.slug} />
          </View>
        ) : null}

        {/* How It Works */}
        {processSteps.length > 0 ? (
          <View className="mt-8 rounded-[1rem] border border-site-edge/80 bg-white p-4 shadow-sm sm:p-6 md:p-8">
            <View className="flex-row items-center justify-between gap-3 pb-2 border-b border-line/40">
              <View className="flex-1">
                <Text className="text-[1.25rem] font-black leading-normal tracking-tight text-navy-900 sm:text-[1.35rem]">
                  How it works
                </Text>
                <Text className="mt-1 text-sm text-text-secondary">
                  Step-by-step verified execution protocol for {service.name.toLowerCase()}
                </Text>
              </View>
              <View className="shrink-0 rounded-full bg-site-tint px-3 py-1">
                <Text className="text-xs font-bold text-action">
                  {processSteps.length} Steps
                </Text>
              </View>
            </View>
            <ProcessSteps steps={processSteps} />
          </View>
        ) : null}

        {/* What's Included / Not Included */}
        {cover.length > 0 ? (
          <View className="mt-8 rounded-[1rem] bg-white p-4 sm:p-6 md:p-8 shadow-sm">
            <PolicyList policies={cover} kinds={COVER_KINDS} />
          </View>
        ) : null}

        {/* The same order as the service sheet: tools, what to keep ready, notes, then terms. */}
        {hasVisitDetails ? (
          <View className="mt-8 gap-6 rounded-[1rem] bg-white p-4 sm:p-6 md:p-8 shadow-sm">
            <IconTileGrid title="The professional brings" items={equipment} />
            <IconTileGrid title="Please keep ready" items={keepReady} fallbackIcon="phosphor:check-circle" />
            <PolicyList policies={service.policies} kinds={["GOOD_TO_KNOW"]} />
            {showCancellation ? (
              <CancellationTerms policy={cancellationPolicy.data} isLoading={cancellationPolicy.isLoading} />
            ) : null}
          </View>
        ) : null}

        {/* Verified Professionals */}
        <ServiceProfessionals service={service} />

        {/* Frequently Asked Questions */}
        <View
          onLayout={(event) => {
            setFaqOffsetY(event.nativeEvent.layout.y);
          }}
        >
          <ServiceFaqSection faqs={faqs} />
        </View>
      </View>
    </ScrollView>
  );
}
