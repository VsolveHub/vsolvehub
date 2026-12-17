import { usePagedList } from "@vsolve/query/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Clock, FileText, MapPin, MessageSquare, ShieldCheck, Star } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { DesktopSiteFooter } from "@/features/session/view/desktop-site-footer";
import {
  formatPaise,
  pricePeriodOf,
  reviewPhotoUrls,
  roomOccupancyLabel,
  stayLengthLabel,
  type StayProperty,
  type StayReview,
} from "../model";
import { fetchStayReviewsPage, fetchStays } from "../queries";
import { StayActionPanel, type StayActionMode } from "./stay-action-panel";
import { getAmenityIcon } from "./amenity-icon";
import { StayCard } from "./stay-card";
import { StayReviewSheet } from "./stay-review-sheet";
import { LookSwitcher } from "./look-switcher";
import { NoStayPhotos } from "./no-stay-photos";
import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { pickLook, visibleLooks } from "../looks";

export function DesktopStayDetail({ property }: { property: StayProperty }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const period = pricePeriodOf(property.price_period);
  const params = useLocalSearchParams<{ room?: string; look?: string; action?: string }>();
  const [mode, setMode] = useState<StayActionMode>(params.action === "visit" ? "visit" : "enquire");
  const units = property.units;
  const [selectedUnitId, setSelectedUnitId] = useState(params.room ?? "");
  const [selectedLookId, setSelectedLookId] = useState(params.look ?? "");
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const selectRoom = (id: string) => {
    setSelectedUnitId(id);
    setSelectedLookId("");
    setActivePhotoIdx(0);
  };

  const currentUnit = units.find((u) => u.id === selectedUnitId) ?? units[0];
  const currentLook = currentUnit ? pickLook(currentUnit, selectedLookId) : undefined;
  const switchableLooks = currentUnit ? visibleLooks(currentUnit) : [];

  // Gallery media selection
  const lookMediaUrls = currentLook?.media?.map((m) => m.url).filter(Boolean) ?? [];
  const unitMediaUrls = currentUnit?.media?.map((m) => m.url).filter(Boolean) ?? [];
  const propertyImages = (property.media ?? []).map((m) => m.url).filter(Boolean);
  const rawImages =
    lookMediaUrls.length > 0
      ? lookMediaUrls
      : unitMediaUrls.length > 0
        ? unitMediaUrls
        : propertyImages;
  const images = rawImages.map((u) => resolveImageUrl(u) || u);

  const prevPhoto = () => {
    if (images.length < 2) return;
    setActivePhotoIdx((curr) => (curr - 1 + images.length) % images.length);
  };

  const nextPhoto = () => {
    if (images.length < 2) return;
    setActivePhotoIdx((curr) => (curr + 1) % images.length);
  };

  const amenities = property.amenities ?? [];
  const highlights = property.highlights ?? [];
  const pages=usePagedList(["stay-reviews",property.id],cursor=>fetchStayReviewsPage(property.id,cursor),{enabled:property.review_count > (property.reviews?.length??0)});
  const latest = property.reviews ?? [];
  const reviews = [...latest,...pages.items.filter(item=>!latest.some(review=>review.id===item.id))];
  const reviewCount=property.review_count ?? reviews.length;
  const averageRating=property.average_rating != null ? Number(property.average_rating).toFixed(1) : null;


  // Similar Stays Query
  const city = property.location_text ? property.location_text.split(",")[0]?.trim() : undefined;
  const { data: stays = [] } = useQuery({
    queryKey: ["similar-stays", property.id, city],
    queryFn: () => fetchStays({ location: city, limit: 6 }),
    staleTime: 60_000,
  });
  const similarStays = stays.filter((s) => s.id !== property.id).slice(0, 3);

  return (
    <ScrollView
      className="flex-1 bg-warm-50"
      contentContainerClassName="min-h-screen justify-between"
      showsVerticalScrollIndicator
    >
      <View className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
        {/* Top Back Navigation Breadcrumb matching Web Customer Portal 100% */}
        <View className="flex-row items-center">
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Back to Stays & PG"
            onPress={() => router.push("/stays")}
            className="flex-row items-center gap-1.5 -ml-1 px-1 py-1 cursor-pointer group"
          >
            <ArrowLeft size={15} color="#6B6560" />
            <Text className="text-sm font-bold text-[#6B6560] group-hover:text-navy-900">
              Back to Stays & PG
            </Text>
          </Pressable>
        </View>

        {/* Main 2-Column Responsive Layout */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 32,
            width: "100%",
          }}
          className="w-full flex-row items-start"
        >
          {/* ========================================================= */}
          {/* LEFT COLUMN: Photo Gallery, Info, Rooms, Amenities, Reviews */}
          {/* ========================================================= */}
          <View style={{ flex: 7, minWidth: 0 }} className="flex-col gap-6">
            {/* Inset Photo Gallery Carousel matching Web */}
            <View className="flex-col gap-2">
              <View className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-line bg-surface-sunken">
                {images.length > 0 ? (
                  <Image
                    source={{ uri: images[activePhotoIdx] }}
                    contentFit="cover"
                    style={{ width: "100%", height: "100%" }}
                    transition={250}
                  />
                ) : (
                  <NoStayPhotos title={property.title} />
                )}

                {images.length > 1 ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Previous photo"
                      hitSlop={8}
                      onPress={prevPhoto}
                      className="absolute left-3 top-1/2 -translate-y-1/2 size-9 items-center justify-center rounded-full border border-line bg-white/90 shadow-xs hover:bg-white cursor-pointer active:scale-95"
                    >
                      <ChevronLeft size={16} color="#0F172A" />
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Next photo"
                      hitSlop={8}
                      onPress={nextPhoto}
                      className="absolute right-3 top-1/2 -translate-y-1/2 size-9 items-center justify-center rounded-full border border-line bg-white/90 shadow-xs hover:bg-white cursor-pointer active:scale-95"
                    >
                      <ChevronRight size={16} color="#0F172A" />
                    </Pressable>

                    <View className="absolute bottom-3 right-3 rounded-lg border border-line bg-white/90 px-2 py-0.5 backdrop-blur-xs">
                      <Text className="text-[11px] font-bold text-navy-900">
                        {activePhotoIdx + 1}/{images.length}
                      </Text>
                    </View>
                  </>
                ) : null}
              </View>

              {/* Thumbnail strip */}
              {images.length > 1 ? (
                <View className="flex-row gap-2 pb-0.5">
                  {images.map((url: string, i: number) => {
                    const selected = i === activePhotoIdx;
                    return (
                      <Pressable
                        key={i}
                        onPress={() => setActivePhotoIdx(i)}
                        className={`h-16 w-20 overflow-hidden rounded-xl border-2 transition cursor-pointer ${selected
                            ? "border-[#EA580C] shadow-xs"
                            : "border-transparent opacity-75 hover:opacity-100"
                          }`}
                      >
                        <Image
                          source={{ uri: url }}
                          contentFit="cover"
                          style={{ width: "100%", height: "100%" }}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {/* Room Look Switcher if multiple looks */}
            {currentLook && switchableLooks.length > 1 ? (
              <LookSwitcher
                looks={switchableLooks}
                selectedId={currentLook.id}
                roomStyle={property.room_style}
                onSelect={(lookId) => {
                  setSelectedLookId(lookId);
                  setActivePhotoIdx(0);
                }}
              />
            ) : null}

            {/* Main Property Info Card */}
            <View className="rounded-2xl border border-line bg-white p-6 shadow-xs">
              {/* Verified host badge */}
              <View className="flex-row items-center gap-1.5 self-start rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5">
                <ShieldCheck size={13} color="#059669" />
                <Text className="text-xs font-semibold text-emerald-700">
                  Verified host
                </Text>
              </View>

              {/* Title */}
              <Text className="mt-3 text-2xl sm:text-3xl font-extrabold text-navy-900">
                {property.title}
              </Text>

              {/* Host info: the listing's own host, or no line */}
              <Text className="mt-1 text-xs text-slate-500 font-medium">
                  Listed by a <Text className="font-bold text-navy-900">verified owner</Text>
                </Text>

              {/* Location with MapPin */}
              {property.location_text ? (
                <View className="mt-2 flex-row items-center gap-1.5">
                  <MapPin size={14} color="#EA580C" />
                  <Text className="text-xs text-slate-500">
                    {property.location_text}
                  </Text>
                </View>
              ) : null}

              {/* Minimum stay */}
              {property.min_stay_nights && property.min_stay_nights > 1 ? (
                <View className="mt-2 flex-row items-center gap-1.5">
                  <Clock size={14} color="#EA580C" />
                  <Text className="text-xs text-slate-500">
                    Minimum stay: {stayLengthLabel(property.min_stay_nights, period)}
                  </Text>
                </View>
              ) : null}

              {/* About this stay */}
              {property.description?.trim() ? (
                <View className="mt-6 border-t border-slate-100 pt-5">
                  <Text className="text-sm font-bold text-navy-900">
                    About this stay
                  </Text>
                  <Text className="mt-2 text-sm leading-relaxed text-slate-600 whitespace-pre-line">
                    {property.description}
                  </Text>
                </View>
              ) : null}

              {/* Highlights / About this place */}
              {highlights.length > 0 ? (
                <View className="mt-6 border-t border-slate-100 pt-5">
                  <Text className="text-sm font-bold text-navy-900">
                    About this place
                  </Text>
                  <View className="mt-3 flex-row flex-wrap">
                    {highlights.map((h, i) => (
                      <View key={i} className="w-1/2 py-1.5 pr-2">
                        <Text className="text-[11px] text-slate-400">{h.label}</Text>
                        <Text className="text-xs font-bold text-navy-900">{h.value}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* Available Room Configurations */}
              <View className="mt-6 border-t border-slate-100 pt-5">
                <Text className="text-sm font-bold text-navy-900">
                  Available Room Configurations
                </Text>
                <View className="mt-3 gap-2.5">
                  {units.map((unit) => {
                    const isSelected = currentUnit?.id === unit.id;
                    return (
                      <Pressable
                        key={unit.id}
                        onPress={() => selectRoom(unit.id)}
                        className={`flex-row items-center justify-between rounded-xl border p-3.5 transition cursor-pointer ${isSelected
                            ? "border-[#EA580C] bg-[#FFF8F3]"
                            : "border-slate-200 bg-warm-50 hover:border-slate-400"
                          }`}
                      >
                        <View className="flex-1 pr-2">
                          <Text className="text-sm font-bold text-navy-900">
                            {unit.name}
                          </Text>
                          <Text className="text-xs text-slate-500">
                            {roomOccupancyLabel(unit, property.room_style)}
                          </Text>
                        </View>
                        <View className="items-end">
                          <Text className="text-base font-extrabold text-[#EA580C]">
                            {formatPaise(unit.nightly_rate_paise)}
                          </Text>
                          <Text className="text-[10px] text-slate-500">
                            {period === "NIGHT" ? "per night" : "per month"}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Amenities */}
              <View className="mt-6 border-t border-slate-100 pt-5">
                <Text className="text-sm font-bold text-navy-900">Amenities</Text>
                {amenities.length > 0 ? (
                  <View className="mt-3 flex-row flex-wrap gap-2.5">
                    {amenities.map((amenity) => {
                      const Icon = getAmenityIcon(amenity.key);
                      return (
                        <View
                          key={amenity.key}
                          className="flex-row items-center gap-2 rounded-xl border border-slate-200 bg-warm-50 px-3 py-2"
                        >
                          <Icon size={14} color="#EA580C" />
                          <Text className="text-xs font-medium text-navy-900">
                            {amenity.label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <Text className="mt-2 text-xs text-slate-500">
                    The host hasn&apos;t listed amenities. Ask when they call you.
                  </Text>
                )}
              </View>
            </View>

            {/* How enquiries work Card */}
            <View className="rounded-2xl border border-line bg-white p-6 shadow-xs gap-2.5">
              <View className="flex-row items-center gap-2">
                <CheckCircle2 size={16} color="#059669" />
                <Text className="text-sm font-bold text-navy-900">
                  How enquiries work
                </Text>
              </View>
              <Text className="text-xs leading-relaxed text-slate-600">
                Send your dates. The host sees your name and phone number and calls you to
                confirm. Nothing is paid online, and you can withdraw any time before the host
                confirms.
              </Text>
            </View>

            {/* House Rules & Guidelines Card */}
            {property.house_rules?.trim() ? (
              <View className="rounded-2xl border border-line bg-white p-6 shadow-xs gap-2.5">
                <View className="flex-row items-center gap-2">
                  <FileText size={16} color="#EA580C" />
                  <Text className="text-sm font-bold text-navy-900">
                    House Rules & Guidelines
                  </Text>
                </View>
                <Text className="text-xs leading-relaxed text-slate-600 whitespace-pre-line">
                  {property.house_rules}
                </Text>
              </View>
            ) : null}


            <View className="rounded-2xl border border-line bg-white p-6 shadow-xs gap-3">
              <View className="flex-row items-center justify-between border-b border-slate-100 pb-3">
                <View className="flex-row items-center gap-2">
                  <Star size={18} color="#F59E0B" fill="#F59E0B" />
                  <Text className="text-sm font-extrabold text-navy-900">
                    {averageRating
                      ? `${averageRating} · ${reviewCount} Review${reviewCount === 1 ? "" : "s"
                      }`
                      : "Guest Reviews"}
                  </Text>
                </View>

                {property.can_review ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setReviewOpen(true)}
                    className="flex-row items-center gap-1.5 rounded-xl border border-slate-200 bg-warm-50 px-3 py-1.5 hover:bg-slate-100 cursor-pointer"
                  >
                    <MessageSquare size={13} color="#0F172A" />
                    <Text className="text-xs font-bold text-navy-900">
                      Write a review
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {!property.can_review && property.review_opens_on ? <Text className="text-sm text-text-secondary">You can review after you move in on {new Date(property.review_opens_on+"T12:00:00").toLocaleDateString("en-IN")}.</Text>:null}
          {reviews.length > 0 ? (
                <View className="gap-4 pt-1">
                  {reviews.map((rev: StayReview, idx: number) => (
                    <View
                      key={rev.id || idx}
                      className="gap-1.5 border-b border-slate-100 pb-3 last:border-b-0 last:pb-0"
                    >
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs font-bold text-navy-900">
                          {rev.customer_name || "Verified Guest"}
                        </Text>
                        <View className="flex-row items-center gap-0.5">
                          {Array.from({ length: rev.rating ?? 5 }).map((_, i) => (
                            <Star key={i} size={12} color="#F59E0B" fill="#F59E0B" />
                          ))}
                        </View>
                      </View>

                      {rev.comment ? (
                        <Text className="text-xs leading-relaxed text-slate-600">
                          {rev.comment}
                        </Text>
                      ) : null}

                      {reviewPhotoUrls(rev.image_urls).length > 0 ? (
                        <View className="flex-row flex-wrap gap-2 pt-1">
                          {reviewPhotoUrls(rev.image_urls).map((photoUrl, pIdx) => (
                            <View
                              key={pIdx}
                              className="size-16 overflow-hidden rounded-xl border border-line"
                            >
                              <Image
                                source={{ uri: photoUrl }}
                                contentFit="cover"
                                style={{ width: "100%", height: "100%" }}
                              />
                            </View>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : (
                <Text className="py-1 text-xs text-slate-500">
                  No guest reviews yet.
                </Text>
              )}
          {pages.error ? <Text accessibilityRole="button" onPress={()=>void pages.refetch()} className="py-3 text-danger-text">Could not load reviews. Retry</Text> : pages.hasMore ? <Text accessibilityRole="button" onPress={()=>{if(!pages.loadingMore)void pages.loadMore()}} className="py-3 text-center font-semibold text-action">{pages.loadingMore?"Loading…":"Show more reviews"}</Text>:null}
            </View>
          </View>

          <View
            style={{ flex: 5, minWidth: 0 }}
            className="self-start gap-4 rounded-card border border-line bg-surface p-6 shadow-raised web:sticky web:top-6"
          >
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Text className="text-xl font-bold text-text">Contact the owner</Text>
              <View className="flex-row items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5">
                <ShieldCheck size={14} color={COLOR_TOKENS.successText} />
                <Text className="text-xs font-semibold text-emerald-700">Verified host</Text>
              </View>
            </View>
            <StayActionPanel
              key={property.id}
              property={property}
              mode={mode}
              onModeChange={setMode}
              initialUnitId={currentUnit?.id}
              initialLookId={currentLook?.id}
              onSelectUnit={selectRoom}
            />
          </View>
        </View>

        {/* Similar Stays You May Like Section matching Web Customer Portal */}
        {similarStays.length > 0 && (
          <View className="mt-12 border-t border-slate-200/80 pt-8">
            <View className="flex-row items-center justify-between mb-6">
              <View>
                <Text className="text-xl font-bold text-navy-900">
                  Similar Stays You May Like
                </Text>
                <Text className="mt-0.5 text-xs text-slate-500">
                  Other verified rooms and accommodation in this area
                </Text>
              </View>
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push("/stays")}
                className="cursor-pointer"
              >
                <Text className="text-xs font-bold text-[#EA580C] hover:underline">
                  View all stays →
                </Text>
              </Pressable>
            </View>

            <View className="flex-row flex-wrap -mx-2.5">
              {similarStays.map((item) => (
                <View
                  key={item.id}
                  className="w-full md:w-[calc(50%-1.25rem)] lg:w-[calc(33.333%-1.25rem)] m-2.5"
                >
                  <StayCard property={item} />
                </View>
              ))}
            </View>
          </View>
        )}
      </View>

      {/* Review submission sheet modal */}
      <StayReviewSheet
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        propertyId={property.id}
        onSuccess={() => {
          setReviewOpen(false);
          void queryClient.invalidateQueries({
            queryKey: ["stay-property", property.slug || property.id],
          });
        }}
      />
      <DesktopSiteFooter />
    </ScrollView>
  );
}

