
import { cursorFromNextUrl } from "@vsolve/query/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
// Ported from frontend/apps/customer/app/(flow)/stays/[slug]/page.tsx
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Button, COLOR_TOKENS, ErrorState, PhotoViewer, Skeleton, Text, type ViewerPhoto } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Star,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from "react-native";

import { useIsDesktop } from "@/lib/responsive";
import { SITE_COLORS } from "@/lib/site-colors";
import { lookTitle, pickLook, visibleLooks } from "../looks";
import {
  formatPaise,
  formatVisitTime,
  pricePeriodOf,
  reviewPhotoUrls,
  roomConfigurationFacilities,
  roomConfigurationName,
  roomOccupancyLabel,
  startingPriceText,
  stayLengthLabel,
  unitPriceText,
  type StayProperty,
} from "../model";
import { fetchStayProperty, fetchStayReviewsPage, fetchStays } from "../queries";
import { THEME_COLORS } from "../theme-colors";
import { AreaMap } from "./area-map";
import { getAmenityIcon } from "./amenity-icon";
import { DesktopStayDetail } from "./desktop-stay-detail";
import { LookSwitcher } from "./look-switcher";
import { StayActionSheet, type StayActionMode } from "./stay-action-panel";
import { StayCard } from "./stay-card";
import { StayImageGallery } from "./stay-image-gallery";
import { StayReviewSheet } from "./stay-review-sheet";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const CARD = "gap-3 rounded-card border border-line bg-surface p-6";
const SECTION = "mt-6 border-t border-line/70 pt-5";

export function StayDetailScreen({ slug }: { slug: string }) {
  const router = useRouter();
  const isDesktop = useIsDesktop();

  const {
    data: property,
    isLoading,
    error: fetchError,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ["stay-property", slug],
    queryFn: () => fetchStayProperty(slug),
    enabled: Boolean(slug),
  });

  // Links shared before slugs carry the property id; send them to the canonical address.
  useEffect(() => {
    if (property?.slug && slug && slug !== property.slug) {
      router.replace(`/stays/${property.slug}` as never);
    }
  }, [property?.slug, slug, router]);

  if (isLoading) {
    return (
      <View className="flex-1 gap-4 bg-canvas p-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="aspect-[4/3] w-full rounded-card" />
        <Skeleton className="h-10 w-3/4" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </View>
    );
  }

  if (fetchError || !property) {
    return (
      <View className="flex-1 justify-center bg-canvas p-6">
        <ErrorState
          title="Property not available"
          message={fetchError ? (fetchError as Error).message : "This property does not exist or has been removed."}
          actionLabel="Retry"
          onAction={() => void refetch()}
        />
      </View>
    );
  }

  if (isDesktop) {
    return <DesktopStayDetail property={property} />;
  }

  return <StayDetailLoaded property={property} isRefetching={isRefetching} refetch={refetch} />;
}

function StayDetailLoaded({
  property,
  isRefetching,
  refetch,
}: {
  property: StayProperty;
  isRefetching: boolean;
  refetch: () => void;
}) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const actionStyle = width < 380 ? { paddingHorizontal: width < 350 ? 8 : 12 } : undefined;
  // A search card opens the page on its room type and look (?room=&look=); other pages link
  // straight to the visit tab (?action=visit) or the review form (?review=1).
  const params = useLocalSearchParams<{ room?: string; look?: string; action?: string; review?: string }>();
  const [actionMode, setActionMode] = useState<StayActionMode>(params.action === "visit" ? "visit" : "enquire");
  const [actionOpen, setActionOpen] = useState(params.action === "visit");
  const [reviewOpen, setReviewOpen] = useState(params.review === "1");
  const [selectedUnitId, setSelectedUnitId] = useState<string>(params.room ?? "");
  const [selectedLookId, setSelectedLookId] = useState<string>(params.look ?? "");
  const [viewer, setViewer] = useState<{ photos: ViewerPhoto[]; index: number } | null>(null);

  const amenities = property.amenities ?? [];
  const highlights = property.highlights ?? [];
  const pages = useInfiniteQuery({
    queryKey: ["stay-reviews", property.id],
    enabled: false,
    initialPageParam: "",
    queryFn: ({ pageParam }) => fetchStayReviewsPage(property.id, pageParam || undefined),
    getNextPageParam: (page) => page.next ? cursorFromNextUrl(page.next) : undefined,
  });
  const latest = property.reviews ?? [];
  const older = pages.data?.pages.flatMap((page) => page.results) ?? [];
  const reviews = [...latest, ...older.filter((row) => !latest.some((item) => item.id === row.id))];
  const reviewCount = property.review_count ?? reviews.length;
  const averageRating = property.average_rating != null ? Number(property.average_rating).toFixed(1) : null;

  const currentUnit = property.units.find((unit) => unit.id === selectedUnitId) ?? property.units[0];
  const currentLook = pickLook(currentUnit, selectedLookId);
  const switchable = currentUnit ? visibleLooks(currentUnit) : [];
  // The gallery shows the chosen look's photos; the building's own photos otherwise.
  const lookMedia = currentLook?.media ?? [];
  const activeMedia = (lookMedia.length > 0 ? lookMedia : property.media) as StayProperty["media"];
  const galleryTitle = currentUnit ? `${property.title} · ${lookTitle(currentUnit, currentLook)}` : property.title;

  const openSheet = (mode: StayActionMode) => {
    setActionMode(mode);
    setActionOpen(true);
  };

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-6 px-4 py-8"
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
      >
        {/* Top back navigation */}
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Back to Stays & PG"
          onPress={() => router.push("/stays" as never)}
          className="-ml-1 min-h-11 flex-row items-center gap-1.5 self-start px-1"
        >
          <ArrowLeft size={14} color={COLOR_TOKENS.textSecondary} />
          <Text className="text-sm font-bold text-text-secondary">Back to Stays & PG</Text>
        </Pressable>

        <StayImageGallery key={currentLook?.id ?? "property"} media={activeMedia} title={galleryTitle} />

        {currentLook ? (
          <LookSwitcher
            looks={switchable}
            selectedId={currentLook.id}
            roomStyle={property.room_style}
            onSelect={setSelectedLookId}
          />
        ) : null}

        <View className="rounded-card border border-line bg-surface p-6">
          {/* The host's application was reviewed by Operations before any listing went live. */}
          <View className="flex-row items-center gap-1 self-start rounded-full border border-success-line bg-success-surface px-2.5 py-1">
            <ShieldCheck size={14} color={COLOR_TOKENS.success} />
            <Text className="text-xs font-bold text-success-text">Verified host</Text>
          </View>

          <Text accessibilityRole="header" className="mt-3 text-2xl font-extrabold text-text">
            {property.title}
          </Text>

          <Text className="mt-1 text-xs font-medium text-text-secondary">
            Listed by a <Text className="text-xs font-bold text-text">verified owner</Text>
          </Text>

          {property.location_text ? (
            <View className="mt-2 flex-row items-center gap-1.5">
              <MapPin size={14} color={COLOR_TOKENS.action} />
              <Text className="flex-1 text-xs text-text-secondary">{property.location_text}</Text>
            </View>
          ) : null}

          {/* The area only: the server rounds the host's pin to about a kilometre and the map
              carries no marker, so it never points at the building. */}
          {property.area_latitude && property.area_longitude ? (
            <View className="mt-3">
              <AreaMap
                latitude={property.area_latitude}
                longitude={property.area_longitude}
                title={`Map of the area around ${property.title}`}
              />
            </View>
          ) : null}

          {property.min_stay_nights && property.min_stay_nights > 1 ? (
            <View className="mt-2 flex-row items-center gap-1.5">
              <Clock size={14} color={COLOR_TOKENS.info} />
              <Text className="flex-1 text-xs text-text-secondary">
                Minimum stay: {stayLengthLabel(property.min_stay_nights, pricePeriodOf(property.price_period))}
              </Text>
            </View>
          ) : null}

          {property.description?.trim() ? (
            <View className={SECTION}>
              <Text accessibilityRole="header" className="text-sm font-bold text-text">
                About this stay
              </Text>
              <Text className="mt-2 text-sm leading-relaxed text-text-secondary">{property.description}</Text>
            </View>
          ) : null}

          {highlights.length > 0 ? (
            <View className={SECTION}>
              <Text accessibilityRole="header" className="text-sm font-bold text-text">
                About this place
              </Text>
              <View className="mt-3 flex-row flex-wrap gap-y-2">
                {highlights.map((row) => (
                  <View key={row.label} className="w-1/2 pr-4">
                    <Text className="text-xs text-text-secondary">{row.label}</Text>
                    <Text className="text-xs font-semibold text-text">{row.value}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Room types */}
          <View className={SECTION}>
            <Text accessibilityRole="header" className="text-sm font-bold text-text">
              Room types
            </Text>
            <View className="mt-3 gap-3">
              {property.units.map((unit) => (
                <View key={unit.id} className="gap-3 rounded-control border border-line bg-surface-sunken p-3.5">
                  <View>
                    <Text className="text-sm font-bold text-text">{roomConfigurationName(unit)}</Text>
                    <View className="mt-2 flex-row flex-wrap gap-1.5">
                      {[...roomConfigurationFacilities(unit.attributes), ...unit.custom_features].map((facility) => (
                        <Text
                          key={facility}
                          className="rounded-control border border-line bg-surface px-2 py-1 text-xs text-text-secondary"
                        >
                          {facility}
                        </Text>
                      ))}
                    </View>
                    <Text className="text-xs text-text-secondary">{roomOccupancyLabel(unit, property.room_style)}</Text>
                  </View>
                  <View className="gap-2">
                    <Text className="text-sm font-bold text-action">{unitPriceText(unit)}</Text>
                    {unit.deposit_paise != null ? (
                      <Text className="text-xs text-text-secondary">
                        Deposit {formatPaise(unit.deposit_paise)} · paid to owner
                      </Text>
                    ) : null}
                    <Button
                      variant="secondary"
                      className="min-h-11 self-start"
                      onPress={() => {
                        setSelectedUnitId(unit.id);
                        openSheet("enquire");
                      }}
                    >
                      Enquire
                    </Button>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Amenities: only what the host said yes to, labelled by the server. */}
          <View className={SECTION}>
            <Text accessibilityRole="header" className="text-sm font-bold text-text">
              Amenities
            </Text>
            {amenities.length > 0 || property.custom_amenities.length > 0 ? (
              <View className="mt-3 flex-row flex-wrap gap-3">
                {amenities.map((amenity) => {
                  const Icon = getAmenityIcon(amenity.key);
                  return (
                    <View
                      key={amenity.key}
                      className="w-[47%] flex-row items-center gap-2 rounded-control border border-line/60 bg-surface-sunken p-2.5"
                    >
                      <Icon size={16} color={COLOR_TOKENS.action} />
                      <Text className="flex-1 text-xs text-text">{amenity.label}</Text>
                    </View>
                  );
                })}
                {property.custom_amenities.map((amenity) => (
                  <View
                    key={`custom-${amenity}`}
                    className="w-[47%] flex-row items-center gap-2 rounded-control border border-line/60 bg-surface-sunken p-2.5"
                  >
                    <CheckCircle2 size={16} color={COLOR_TOKENS.action} />
                    <Text className="flex-1 text-xs text-text">{amenity}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text className="mt-2 text-xs text-text-secondary">
                The host hasn&apos;t listed amenities. Ask when they call you.
              </Text>
            )}
          </View>
        </View>

        {/* How enquiries work: every stay is an enquiry; nothing is paid online. */}
        <View className={CARD}>
          <View className="flex-row items-center gap-2">
            <CheckCircle2 size={16} color={THEME_COLORS.emerald600} />
            <Text accessibilityRole="header" className="text-sm font-bold text-text">
              How enquiries work
            </Text>
          </View>
          <Text className="text-xs leading-relaxed text-text-secondary">
            The owner calls → visit first → the owner marks it booked.
          </Text>
          <Text className="text-sm font-semibold text-text">Never pay before you see the room.</Text>
        </View>

        <View className="rounded-card border border-line bg-surface p-6">
          <View className="flex-row items-center gap-2">
            <Clock size={16} color={COLOR_TOKENS.action} />
            <Text accessibilityRole="header" className="text-sm font-bold text-text">
              Visiting hours
            </Text>
          </View>
          {property.visits_offered && property.visit_slots.length ? (
            <View className="mt-3 gap-2">
              {property.visit_slots.map((slot) => (
                <View key={slot.id} className="flex-row justify-between gap-3">
                  <Text className="text-sm text-text-secondary">{WEEKDAYS[slot.weekday]}</Text>
                  <Text className="text-sm text-text-secondary">
                    {formatVisitTime(slot.start_time)}–{formatVisitTime(slot.end_time)}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <Text className="mt-2 text-sm text-text-secondary">Ask the owner about visiting times.</Text>
          )}
        </View>

        {/* House rules */}
        {property.house_rules ? (
          <View className={CARD}>
            <View className="flex-row items-center gap-2">
              <FileText size={16} color={COLOR_TOKENS.action} />
              <Text accessibilityRole="header" className="text-sm font-bold text-text">
                House Rules & Guidelines
              </Text>
            </View>
            <Text className="text-xs leading-relaxed text-text-secondary">{property.house_rules}</Text>
          </View>
        ) : null}


        <View className="gap-4 rounded-card border border-line bg-surface p-6">
          <View className="flex-row flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <View className="flex-row items-center gap-2">
              <Star size={20} color={SITE_COLORS["review-star"]} fill={SITE_COLORS["review-star"]} />
              <Text accessibilityRole="header" className="text-base font-extrabold text-text">
                {averageRating
                  ? `${averageRating} · ${reviewCount} Review${reviewCount === 1 ? "" : "s"}`
                  : "Guest Reviews"}
              </Text>
            </View>
            {property.can_review ? (
              <Button
                size="md"
                variant="secondary"
                className="shadow-sm"
                icon={<MessageSquare size={14} color={COLOR_TOKENS.actionSecondaryText} />}
                onPress={() => setReviewOpen(true)}
              >
                Write a review
              </Button>
            ) : null}
          </View>

          {!property.can_review && property.review_opens_on ? <Text className="text-sm text-text-secondary">You can review after you move in on {new Date(property.review_opens_on+"T12:00:00").toLocaleDateString("en-IN")}.</Text>:null}
          {reviews.length > 0 ? (
            <View className="gap-4">
              {reviews.map((review, index) => {
                const photos = reviewPhotoUrls(review.image_urls);
                return (
                  <View
                    key={review.id}
                    className={`gap-1.5 ${index > 0 ? "border-t border-line/60 pt-4" : ""}`}
                  >
                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs font-bold text-text">{review.customer_name || "Verified Guest"}</Text>
                      <View className="flex-row items-center gap-0.5">
                        {Array.from({ length: review.rating ?? 5 }).map((_, i) => (
                          <Star key={i} size={12} color={SITE_COLORS["review-star"]} fill={SITE_COLORS["review-star"]} />
                        ))}
                      </View>
                    </View>
                    {review.comment ? (
                      <Text className="text-xs leading-relaxed text-text-secondary">{review.comment}</Text>
                    ) : null}
                    {photos.length > 0 ? (
                      <View className="flex-row flex-wrap gap-2 pt-1">
                        {photos.map((url, photoIndex) => (
                          <Pressable
                            key={url}
                            accessibilityRole="button"
                            accessibilityLabel={`Open guest photo ${photoIndex + 1} of ${photos.length}`}
                            onPress={() =>
                              setViewer({
                                photos: photos.map((photo) => ({ url: photo, alt: "Guest photo" })),
                                index: photoIndex,
                              })
                            }
                          >
                            <Image
                              source={{ uri: url }}
                              accessibilityLabel="Guest photo"
                              contentFit="cover"
                              style={{ width: 64, height: 64 }}
                              className="rounded-control border border-line"
                            />
                          </Pressable>
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : (
            <Text className="py-2 text-xs text-text-secondary">No guest reviews yet.</Text>
          )}
          {reviews.length < reviewCount && (!pages.data || pages.hasNextPage) ? (
            <Button
              size="sm"
              variant="ghost"
              loading={pages.isFetching}
              onPress={() => void pages.fetchNextPage()}
            >
              {pages.error ? "Could not load reviews. Retry" : "Show more reviews"}
            </Button>
          ) : null}
        </View>

        {/* Similar stays */}
        <SimilarStaysSection currentPropertyId={property.id} location={property.location_text} />
      </ScrollView>

      <View
        style={{ paddingBottom: Math.max(12, insets.bottom) }}
        className={`flex-row flex-wrap items-center justify-end border-t border-line bg-surface px-4 pt-3 ${width < 350 ? "gap-2" : "gap-3"}`}
      >
        <Text className="min-w-0 flex-1 text-sm font-bold text-text">
          {startingPriceText(property)}
        </Text>
        <View className={`flex-row items-center ${width < 350 ? "gap-2" : "gap-3"}`}>
          <Button style={actionStyle} onPress={() => openSheet("enquire")}>
            Contact Owner
          </Button>
          <Button
            variant="secondary"
            style={actionStyle}
            disabled={!property.visits_offered}
            onPress={() => openSheet("visit")}
          >
            Visit
          </Button>
        </View>
      </View>

      <StayActionSheet
        property={property}
        open={actionOpen}
        onOpenChange={setActionOpen}
        initialMode={actionMode}
        initialUnitId={selectedUnitId}
        initialLookId={selectedLookId}
      />

      {/* Review submission */}
      <StayReviewSheet
        propertyId={property.id}
        open={reviewOpen && property.can_review}
        onOpenChange={setReviewOpen}
      />

      <PhotoViewer
        open={viewer !== null}
        onOpenChange={(open) => {
          if (!open) setViewer(null);
        }}
        photos={viewer?.photos ?? []}
        index={viewer?.index ?? 0}
        onIndexChange={(index) => setViewer((current) => (current ? { ...current, index } : current))}
        title="Guest photos"
      />
    </View>
  );
}

function SimilarStaysSection({
  currentPropertyId,
  location,
}: {
  currentPropertyId: string;
  location?: string;
}) {
  const router = useRouter();
  const city = location ? location.split(",")[0]?.trim() : undefined;
  const { data: stays = [] } = useQuery({
    queryKey: ["similar-stays", currentPropertyId, city],
    queryFn: () => fetchStays({ location: city, limit: 6 }),
    staleTime: 60_000,
  });

  const similarStays = stays.filter((s) => s.id !== currentPropertyId).slice(0, 3);
  if (similarStays.length === 0) return null;

  return (
    <View className="mt-2 border-t border-line/70 pt-8">
      <View className="mb-5 flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1">
          <Text accessibilityRole="header" className="text-xl font-bold text-text">
            Similar Stays You May Like
          </Text>
          <Text className="mt-0.5 text-xs text-text-secondary">
            Other verified rooms and accommodation in this area
          </Text>
        </View>
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push("/stays" as never)}
          hitSlop={8}
          className="shrink-0 pt-1"
        >
          <Text className="text-xs font-bold text-action">View all stays →</Text>
        </Pressable>
      </View>
      <View className="gap-5">
        {similarStays.map((item) => (
          <StayCard key={item.id} property={item} />
        ))}
      </View>
    </View>
  );
}
