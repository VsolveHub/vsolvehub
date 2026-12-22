import {EMPTY_EXTRA_FILTERS,extraFilterParams,extraFilterCount} from "../model";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@vsolve/mobile-core";
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  PALETTE,
  Select,
  Skeleton,
  Text,
} from "@vsolve/mobile-ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BadgeCheck, FileCheck2, ShieldCheck, Tag } from "lucide-react-native";
import { useMemo, useState } from "react";
import {
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";

import {
  EMPTY_PLACE,
  NearbyNotice,
  placeKey,
  placeQuery,
  type PlaceFilterValue,
} from "@/features/browse/nearby";
import {
  SplitBrowseShell,
  type TrustBadgeItem,
} from "@/features/browse/split-browse-shell";
import {
  ALL_TILE_SLUG,
  buildBrowseTiles,
} from "@/features/browse/taxonomy-tiles";
import { useCategories } from "@/features/catalog/client-queries";
import type { PricePeriod, StayPropertySummary } from "../model";
import { fetchStays, fetchStayTaxonomy } from "../queries";
import { StayDetailDrawer } from "./stay-detail-drawer";
import { StayRowCard } from "./stay-row-card";
import { StaySidebarFilters } from "./stay-sidebar-filters";

const BROWSE_PAGE_SIZE = 24;

const STAY_TRUST_BADGES: readonly TrustBadgeItem[] = [
  { label: "Verified hosts & properties", icon: ShieldCheck },
  { label: "Instant date quotes", icon: Tag },
  { label: "Direct host communication", icon: BadgeCheck },
];

// The website's "Price period" choices, in its order. The server filters by them.
const PRICE_PERIOD_OPTIONS: readonly { value: PricePeriod | ""; label: string }[] = [
  { value: "", label: "All periods" },
  { value: "MONTH", label: "Per month" },
  { value: "WEEK", label: "Per week" },
  { value: "NIGHT", label: "Per night" },
  { value: "DAY", label: "Per day" },
  { value: "HOUR", label: "Per hour" },
];

export function StaysBrowseScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [listWidth, setListWidth] = useState<number>();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const params = useLocalSearchParams<{ category?: string; service?: string }>();

  const [draftQuery, setDraftQuery] = useState("");
  const [draftPlace, setDraftPlace] = useState<PlaceFilterValue>(EMPTY_PLACE);
  const [appliedQuery, setAppliedQuery] = useState("");
  const [appliedPlace, setAppliedPlace] = useState<PlaceFilterValue>(EMPTY_PLACE);

  const [selectedCategorySlug, setSelectedCategorySlug] = useState<string | undefined>(
    params.category || undefined,
  );
  const [selectedServiceSlug, setSelectedServiceSlug] = useState<string | undefined>(
    params.service || undefined,
  );

  // Sync route param updates when navigating back to the mounted Stays tab.
  const [prevCategoryParam, setPrevCategoryParam] = useState(params.category);
  if (params.category !== prevCategoryParam) {
    setPrevCategoryParam(params.category);
    setSelectedCategorySlug(params.category || undefined);
  }

  const [prevServiceParam, setPrevServiceParam] = useState(params.service);
  if (params.service !== prevServiceParam) {
    setPrevServiceParam(params.service);
    setSelectedServiceSlug(params.service || undefined);
  }
  const [filterAc, setFilterAc] = useState<boolean | undefined>(undefined);
  const [extras,setExtras]=useState(EMPTY_EXTRA_FILTERS);
  const [filterFood, setFilterFood] = useState<boolean | undefined>(undefined);
  const [tenantPreference, setTenantPreference] = useState<string | undefined>(
    undefined,
  );
  const [minPrice, setMinPrice] = useState<number | undefined>(undefined);
  const [maxPrice, setMaxPrice] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState<string>("newest");
  const [period, setPeriod] = useState<PricePeriod | "">("");
  const [selectedProperty, setSelectedProperty] =
    useState<StayPropertySummary | null>(null);

  const categoriesQuery = useCategories();
  const taxonomyQuery = useQuery({
    queryKey: ["stayTaxonomy"],
    queryFn: fetchStayTaxonomy,
    staleTime: 5 * 60 * 1000,
  });

  const taxonomy = taxonomyQuery.data ?? [];
  const activeCategory = taxonomy.find((c) => c.slug === selectedCategorySlug);
  const subServices = activeCategory?.services ?? [];
  const activeServiceParam = selectedServiceSlug || selectedCategorySlug || undefined;

  const staysQuery = useInfiniteQuery({
    queryKey: [
      "stays",
      appliedQuery,
      placeKey(appliedPlace),
      filterAc,
      extras,filterFood,
      minPrice,
      maxPrice,
      tenantPreference,
      activeServiceParam,
      sort,
      period,
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchStays({
        q: appliedQuery || undefined,
        ...placeQuery(appliedPlace),
        service: activeServiceParam,
        ac: filterAc,
        food: filterFood,...extraFilterParams(extras),
        tenant_preference: tenantPreference || undefined,
        min_price: minPrice,
        price_period: period || undefined,
        max_price: maxPrice,
        sort,
        limit: BROWSE_PAGE_SIZE,
        offset: pageParam,
      }),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length < BROWSE_PAGE_SIZE
        ? undefined
        : allPages.reduce((total, page) => total + page.length, 0),
    staleTime: 30_000,
  });

  const stays = (staysQuery.data?.pages.flat() as StayPropertySummary[] | undefined) ?? [];

  const tiles = useMemo(() => {
    const stayCategory = (categoriesQuery.data ?? []).find(
      (c) => c.slug === "rooms-pg-hostel-hotels",
    );
    return buildBrowseTiles({
      category: stayCategory,
      taxonomy: (taxonomyQuery.data ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug ?? c.id,
        services: c.services?.map((s) => ({
          id: s.id,
          name: s.name,
          slug: s.slug ?? s.id,
        })),
      })),
      allLabel: "All Stays",
      allDescription:
        "Verified coliving, PG accommodation, hostels, and short stay rooms with direct host communication.",
      fallbackIconKey: "service",
    });
  }, [categoriesQuery.data, taxonomyQuery.data]);

  const activeTile = useMemo(() => {
    const slug = selectedCategorySlug ?? ALL_TILE_SLUG;
    return tiles.find((t) => t.slug === slug) ?? tiles[0];
  }, [tiles, selectedCategorySlug]);

  const handleSelectTile = (slug: string) => {
    setSelectedCategorySlug(slug === ALL_TILE_SLUG ? undefined : slug);
    setSelectedServiceSlug(undefined);
  };

  const handleSearchSubmit = (overrideQuery?: string) => {
    setAppliedQuery(typeof overrideQuery === "string" ? overrideQuery : draftQuery);
    setAppliedPlace(draftPlace);
  };

  const handlePlaceChange = (nextPlace: PlaceFilterValue, applyNow: boolean) => {
    setDraftPlace(nextPlace);
    if (applyNow) {
      setAppliedPlace(nextPlace);
      setAppliedQuery(draftQuery);
    }
  };

  const clearAllFilters = () => {
    setDraftQuery("");
    setDraftPlace(EMPTY_PLACE);
    setAppliedQuery("");
    setAppliedPlace(EMPTY_PLACE);
    setSelectedCategorySlug(undefined);
    setSelectedServiceSlug(undefined);
    setFilterAc(undefined);
    setFilterFood(undefined); setExtras(EMPTY_EXTRA_FILTERS);
    setTenantPreference(undefined);
    setMinPrice(undefined);
    setMaxPrice(undefined);
    setSort("newest");
    setPeriod("");
  };

  const activeFilterCount = extraFilterCount(extras)+
    (appliedQuery.trim() ? 1 : 0) +
    (appliedPlace.name.trim() || appliedPlace.latitude !== null ? 1 : 0) +
    (selectedServiceSlug ? 1 : 0) +
    (filterAc !== undefined ? 1 : 0) +
    (filterFood !== undefined ? 1 : 0) +
    (tenantPreference ? 1 : 0) +
    (minPrice !== undefined || maxPrice !== undefined ? 1 : 0);

  // As on the website: the sort is not counted as a filter, but it still offers "Clear".
  const hasActiveFilters =
    activeFilterCount > 0 || Boolean(selectedCategorySlug) || sort !== "newest";

  const activeDrawerProperty =
    selectedProperty && stays.find((p) => p.id === selectedProperty.id)
      ? stays.find((p) => p.id === selectedProperty.id)!
      : selectedProperty;

  // As on the website: the count sits beside the category's name.
  const heroSummary = staysQuery.isLoading
    ? "Loading stays…"
    : `${stays.length} ${stays.length === 1 ? "property" : "properties"} available`;

  // As on the website: only a signed-in customer has stays to open.
  const myBookingsLink = signedIn ? (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="My stays"
      onPress={() => router.push("/stays/mine" as never)}
      className={`h-8 flex-row items-center gap-1 rounded-full border border-line bg-canvas ${
        width >= 640 ? "px-3" : "px-2.5"
      }`}
    >
      <FileCheck2 size={14} color={PALETTE.signal[600]} />
      <Text className="text-[11px] font-bold text-navy-900">My stays</Text>
    </Pressable>
  ) : null;

  return (
    <SplitBrowseShell
      sidebarTitle="Stays"
      sidebarDescription="Rooms, PG accommodation, hostels & co-living spaces with verified hosts."
      selectLabel="Select stay type"
      seeAllLabel="See all stay types"
      seeAllModalTitle="All Stay Categories"
      seeAllModalSubtitle="Explore all rooms, PG & short stays available on V Solve Hub"
      backLabel="Home"
      backHref="/"
      headerAction={myBookingsLink}
      tiles={tiles}
      activeTile={activeTile}
      onSelectTile={handleSelectTile}
      activeFilterCount={activeFilterCount}
      sidebarFilters={
        <StaySidebarFilters extras={extras} onExtrasChange={setExtras}
          draftQuery={draftQuery}
          onDraftQueryChange={setDraftQuery}
          onSearchSubmit={handleSearchSubmit}
          draftPlace={draftPlace}
          appliedPlace={appliedPlace}
          onPlaceChange={handlePlaceChange}
          subServices={subServices}
          selectedServiceSlug={selectedServiceSlug}
          onSelectServiceSlug={setSelectedServiceSlug}
          filterAc={filterAc}
          onAcChange={setFilterAc}
          onFoodChange={setFilterFood}
          onToggleAc={() =>
            setFilterAc((prev) => (prev === true ? undefined : true))
          }
          filterFood={filterFood}
          onToggleFood={() =>
            setFilterFood((prev) => (prev === true ? undefined : true))
          }
          tenantPreference={tenantPreference}
          onSelectTenantPreference={setTenantPreference}
          sort={sort}
          onSelectSort={setSort}
          minPrice={minPrice}
          maxPrice={maxPrice}
          onPriceChange={(min, max) => {
            setMinPrice(min);
            setMaxPrice(max);
          }}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearAllFilters}
        />
      }
      heroSummary={heroSummary}
      trustBadges={STAY_TRUST_BADGES}
      centerToolbar={
        <View className="relative z-20 flex-row flex-wrap items-end justify-between gap-3">
          <Field label="Price period" className="z-20">
            <Select
              presentation="dropdown"
              placeholder="Price period"
              value={period}
              options={PRICE_PERIOD_OPTIONS}
              onChange={(event) => setPeriod(event.target.value as PricePeriod | "")}
              className="min-h-11 min-w-[196px]"
            />
          </Field>
          {!staysQuery.isLoading && !staysQuery.error && sort === "newest" ? (
            <NearbyNotice
              place={appliedPlace}
              count={stays.length}
              nearestKm={stays[0]?.distance_km}
              noun="stays"
            />
          ) : null}
        </View>
      }
      centerContent={
        staysQuery.isLoading ? (
          <View className="gap-3">
            {[0, 1, 2, 3].map((idx) => (
              <Skeleton key={idx} className="h-28 w-full rounded-[1.25rem]" />
            ))}
          </View>
        ) : staysQuery.error ? (
          <ErrorState
            title="Could not load stay properties"
            message={(staysQuery.error as Error).message}
            actionLabel="Retry"
            onAction={() => void staysQuery.refetch()}
          />
        ) : stays.length === 0 ? (
          <EmptyState
            title="No stay properties found"
            description="Try switching stay categories or broadening your filters."
            action={
              <Button variant="secondary" onPress={clearAllFilters}>
                Reset Filters
              </Button>
            }
          />
        ) : (
          <View className="gap-3 pb-6" onLayout={({ nativeEvent }) => setListWidth(nativeEvent.layout.width)}>
            {stays.map((property) => (
              <StayRowCard
                availableWidth={listWidth}
                key={property.id}
                property={property}
                isSelected={activeDrawerProperty?.id === property.id}
                onQuickCheck={(item) => setSelectedProperty(item)}
              />
            ))}
            {stays.length > 0 && staysQuery.hasNextPage ? (
              <View className="items-center py-2">
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: staysQuery.isFetchingNextPage }}
                  disabled={staysQuery.isFetchingNextPage}
                  onPress={() => void staysQuery.fetchNextPage()}
                  className="min-h-11 items-center justify-center rounded-xl border border-line bg-surface px-4"
                >
                  <Text className="text-sm font-semibold text-navy-900">
                    {staysQuery.isFetchingNextPage ? "Loading" : "Show more stays"}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        )
      }
      drawerOpen={Boolean(activeDrawerProperty)}
      onCloseDrawer={() => setSelectedProperty(null)}
      drawerContent={
        activeDrawerProperty ? (
          <StayDetailDrawer
            key={activeDrawerProperty.id}
            property={activeDrawerProperty}
            onClose={() => setSelectedProperty(null)}
          />
        ) : null
      }
    />
  );
}
