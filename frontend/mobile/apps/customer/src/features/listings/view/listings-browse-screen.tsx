// Ported from frontend/apps/customer/app/(flow)/listings/page.tsx (the layout below 1024px)
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@vsolve/mobile-core";
import {
  BROWSE_PAGE_SIZE,
  NO_JOB_FILTERS,
  isLiveApplication,
  jobCategoryKey,
  jobFilterParams,
  jobSortParam,
  type JobFilters,
} from "@vsolve/query/native";
import { COLOR_TOKENS, EmptyState, Skeleton, Text } from "@vsolve/mobile-ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Sparkles, UserRound } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSavedItems } from "../../stays/use-saved-items";
import { fetchJobOptions, fetchListing, fetchListings, fetchMyApplications, type Listing } from "../queries";
import { fetchJobsForYou, fetchMyJobProfile, type JobMatch } from "../seeker-queries";
import { DesktopListingsBrowse } from "./desktop-listings-browse";
import { JobApplyPanel } from "./job-apply-panel";
import { JobCard } from "./job-card";
import { JobsControls } from "./jobs-controls";
import { useIsDesktop, useIsLargeDesktop } from "@/lib/responsive";

export function ListingsBrowseScreen() {
  // The same breakpoint as the website: the phone layout up to 1023px, desktop from 1024px.
  const isLargeDesktop = useIsLargeDesktop();
  if (isLargeDesktop) {
    return <DesktopListingsBrowse />;
  }
  return <PhoneListingsBrowseScreen />;
}

type JobItem = { listing: Listing; match?: JobMatch };

type Row =
  | { kind: "heading" }
  | { kind: "count" }
  | { kind: "profile" }
  | { kind: "jobs"; items: JobItem[] };

const matchesCategory = (listing: Listing, category: string) =>
  !category || jobCategoryKey(listing.job_category, listing.title) === category;

function PhoneListingsBrowseScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ service?: string; apply?: string }>();
  const service = params.service ?? "";
  const applySlug = params.apply ?? "";
  const insets = useSafeAreaInsets();
  // From 768px the app shell draws a header.
  const isTablet = useIsDesktop();
  // From 700px, as on the website, cards sit two to a row.
  const { width } = useWindowDimensions();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const saved = useSavedItems("listing");

  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState(service);
  const [previousService, setPreviousService] = useState(service);
  if (previousService !== service) {
    setPreviousService(service);
    setCategory(service);
  }
  const [filters, setFilters] = useState<JobFilters>(NO_JOB_FILTERS);
  const [draft, setDraft] = useState<JobFilters | null>(null);
  const [sort, setSort] = useState("latest");
  // Saved jobs are kept on the device, so this works signed out too.
  const [showSavedOnly, setSavedOnly] = useState(false);
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null);
  const activeListing = selectedListing?.slug === applySlug ? selectedListing : null;
  const linkedListing = useQuery({
    queryKey: ["listing", applySlug],
    queryFn: () => fetchListing(applySlug),
    enabled: Boolean(applySlug && !activeListing),
  });
  const openListing = applySlug ? activeListing ?? linkedListing.data ?? null : null;

  function openJob(listing: Listing) {
    setSelectedListing(listing);
    router.setParams({ apply: listing.slug });
  }

  function closeJob() {
    setSelectedListing(null);
    router.setParams({ apply: undefined });
  }

  const listingsQuery = useInfiniteQuery({
    queryKey: ["listings", query, location, filters, sort],
    queryFn: ({ pageParam }) =>
      fetchListings({
        q: query || undefined,
        location: location || undefined,
        sort: jobSortParam(sort),
        ...jobFilterParams(filters),
        limit: BROWSE_PAGE_SIZE,
        offset: pageParam,
      }),
    initialPageParam: 0,
    getNextPageParam: (last: Listing[], all: Listing[][]) =>
      last.length < BROWSE_PAGE_SIZE
        ? undefined
        : all.reduce((sum, page) => sum + page.length, 0),
    staleTime: 30_000,
  });
  const optionsQuery = useQuery({
    queryKey: ["job-options"],
    queryFn: fetchJobOptions,
    staleTime: 60 * 60_000,
  });
  const applicationsQuery = useQuery({
    queryKey: ["my-listing-applications"],
    queryFn: fetchMyApplications,
    enabled: signedIn,
    staleTime: 60_000,
  });
  const profileQuery = useQuery({
    queryKey: ["my-job-profile"],
    queryFn: fetchMyJobProfile,
    enabled: signedIn,
  });
  const forYouQuery = useQuery({
    queryKey: ["jobs-for-you"],
    queryFn: fetchJobsForYou,
    enabled: signedIn && Boolean(profileQuery.data),
  });
  const draftQuery = useQuery({
    queryKey: ["listings-draft", query, location, draft],
    queryFn: () =>
      fetchListings({
        q: query || undefined,
        location: location || undefined,
        ...jobFilterParams(draft!),
        limit: BROWSE_PAGE_SIZE,
        offset: 0,
      }),
    enabled: draft !== null,
    staleTime: 30_000,
  });
  const applications = useMemo(() => applicationsQuery.data ?? [], [applicationsQuery.data]);
  const appliedIds = useMemo(
    () => new Set(applications.filter(isLiveApplication).map((row) => row.listing || row.listing_id)),
    [applications],
  );

  const loaded = listingsQuery.data?.pages.flat() ?? [];
  const recommended = signedIn ? (forYouQuery.data ?? []) : [];
  const forYou = showSavedOnly || !profileQuery.data ? [] : recommended;
  const recommendedIds = new Set(recommended.map((row) => row.listing.id));
  const isShown = (listing: Listing) =>
    matchesCategory(listing, category) &&
    (showSavedOnly ? saved.isSaved(listing.id) : !recommendedIds.has(listing.id));
  const shown = loaded.filter(isShown);
  // The count on the filter sheet follows the same rules as the list it will show.
  // A full page means there are more than we counted, so no number is claimed.
  const draftCount =
    draftQuery.data && draftQuery.data.length < BROWSE_PAGE_SIZE
      ? draftQuery.data.filter(isShown).length
      : null;

  const loadFailed = listingsQuery.isError && loaded.length === 0;
  // Category and Saved narrow the loaded pages only, so keep loading until one matches.
  const searchingMore =
    Boolean(category || showSavedOnly) &&
    shown.length === 0 &&
    Boolean(listingsQuery.hasNextPage) &&
    !listingsQuery.isError;
  const { fetchNextPage, isFetchingNextPage } = listingsQuery;
  useEffect(() => {
    if (searchingMore && !isFetchingNextPage) void fetchNextPage();
  }, [searchingMore, isFetchingNextPage, fetchNextPage]);

  const perRow = width >= 700 ? 2 : 1;
  const chunk = (items: JobItem[]): Row[] =>
    Array.from({ length: Math.ceil(items.length / perRow) }, (_, i) => ({
      kind: "jobs" as const,
      items: items.slice(i * perRow, (i + 1) * perRow),
    }));

  const rows: Row[] = [];
  if (!listingsQuery.isLoading && !loadFailed) {
    if (forYou.length > 0) rows.push({ kind: "heading" }, ...chunk(forYou));
    rows.push({ kind: "count" });
    const jobRows = chunk(shown.map((listing) => ({ listing })));
    if (signedIn && !profileQuery.isLoading && !profileQuery.data && jobRows.length > 0) {
      // After two jobs, so jobs are the first thing on the screen.
      jobRows.splice(Math.min(2 / perRow, jobRows.length), 0, { kind: "profile" });
    }
    rows.push(...jobRows);
  }

  const reset = () => {
    setQuery("");
    setLocation("");
    setCategory("");
    setFilters(NO_JOB_FILTERS);
    setSort("latest");
    setSavedOnly(false);
  };

  const renderRow = ({ item }: { item: Row }) => {
    if (item.kind === "heading") {
      return (
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Sparkles size={20} color={COLOR_TOKENS.actionStrong} />
            <Text className="text-base font-extrabold text-text">Jobs for you</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/listings/profile" as never)}
            className="min-h-11 justify-center"
          >
            <Text className="text-sm font-bold text-text">Edit profile</Text>
          </Pressable>
        </View>
      );
    }
    if (item.kind === "count") {
      return (
        <Text accessibilityLiveRegion="polite" className="text-[13px] font-semibold text-text-secondary">
          Showing <Text className="font-bold text-action-strong">{shown.length}</Text>{" "}
          {shown.length === 1 ? "job" : "jobs"}
          {location ? ` in ${location}` : ""}
        </Text>
      );
    }
    if (item.kind === "profile") {
      return (
        <View className="flex-row items-center gap-3 rounded-2xl border border-action-line bg-action-surface px-3.5 py-3">
          <UserRound size={20} color={COLOR_TOKENS.actionStrong} />
          <View className="min-w-0 flex-1">
            <Text className="text-[13px] font-bold text-text">Make your job profile once</Text>
            <Text className="text-xs text-text-secondary">
              See matching jobs and apply in one tap.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/listings/profile" as never)}
            className="min-h-11 justify-center rounded-xl border border-line bg-surface px-3.5"
          >
            <Text className="text-[13px] font-bold text-text">Create</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View className="flex-row gap-3">
        {item.items.map(({ listing, match }) => (
          <JobCard
            key={listing.id}
            listing={listing}
            match={match}
            isSaved={saved.isSaved(listing.id)}
            isApplied={appliedIds.has(listing.id)}
            onToggleSaved={saved.toggle}
            onView={openJob}
          />
        ))}
        {item.items.length < perRow ? <View className="flex-1" /> : null}
      </View>
    );
  };

  const stateButton = (label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-11 justify-center rounded-xl bg-action px-5 active:bg-action-active"
    >
      <Text className="text-[13px] font-extrabold text-action-text">{label}</Text>
    </Pressable>
  );

  const loading = listingsQuery.isLoading || searchingMore;
  const footer = loading ? (
    <View className="flex-row flex-wrap gap-3">
      {[1, 2, 3].map((n) => (
        <View key={n} className={perRow === 2 ? "w-[48%] grow" : "w-full"}>
          <Skeleton className="h-44 rounded-[22px]" />
        </View>
      ))}
    </View>
  ) : loadFailed ? (
    <View accessibilityRole="alert">
      <EmptyState
        className="rounded-[20px] border-dashed"
        title="Could not load job listings"
        description="Check your connection and try again."
        action={stateButton("Try again", () => void listingsQuery.refetch())}
      />
    </View>
  ) : (
    <View className="gap-3">
      {shown.length === 0 ? (
        <EmptyState
          className="rounded-[20px] border-dashed"
          title="No career listings match these filters"
          description="Try different keywords, another city, or reset the filters."
          action={stateButton("Reset all filters", reset)}
        />
      ) : null}
      {listingsQuery.hasNextPage ? (
        <Pressable
          accessibilityRole="button"
          disabled={isFetchingNextPage}
          onPress={() => void fetchNextPage()}
          className="min-h-11 items-center justify-center rounded-xl border border-line bg-surface"
        >
          <Text className="text-sm font-bold text-text">Show more jobs</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View className="flex-1 bg-canvas" style={{ paddingTop: isTablet ? 0 : insets.top }}>
      <FlatList
        data={rows}
        keyExtractor={(row, index) =>
          row.kind === "jobs"
            ? row.items.map((item) => item.listing.id).join()
            : `${row.kind}-${index}`
        }
        renderItem={renderRow}
        contentContainerStyle={{
          paddingTop: width >= 640 ? 24 : 12,
          paddingHorizontal: 16,
          paddingBottom: Math.max(insets.bottom, width >= 640 ? 24 : 48),
        }}
        contentContainerClassName="gap-3"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={listingsQuery.isRefetching}
            onRefresh={() => void listingsQuery.refetch()}
            colors={[COLOR_TOKENS.action]}
            tintColor={COLOR_TOKENS.action}
          />
        }
        // An element, not a component: a new component type each render would drop the keyboard.
        ListHeaderComponent={
          <JobsControls
            query={query}
            onQueryChange={setQuery}
            location={location}
            cities={optionsQuery.data?.cities ?? []}
            onLocationChange={setLocation}
            category={category}
            onCategoryChange={setCategory}
            sort={sort}
            onSortChange={setSort}
            filters={filters}
            workModeOptions={optionsQuery.data?.work_modes ?? []}
            employmentTypeOptions={optionsQuery.data?.job_types ?? []}
            onFiltersChange={setFilters}
            draftCount={draftCount}
            onDraftChange={setDraft}
            savedCount={saved.ids.length}
            savedOnly={showSavedOnly}
            onToggleSavedOnly={() => setSavedOnly((on) => !on)}
            applicationsCount={applications.length}
          />
        }
        ListFooterComponent={footer}
      />
      <JobApplyPanel
        listing={openListing}
        isSaved={openListing ? saved.isSaved(openListing.id) : false}
        onToggleSaved={saved.toggle}
        onClose={closeJob}
      />
    </View>
  );
}
