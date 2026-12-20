// Ported from frontend/apps/customer/app/(flow)/listings/page.tsx (lg+ desktop layout)
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@vsolve/mobile-core";
import {
  COLOR_TOKENS,
  EmptyState,
  ErrorState,
  MAX_FONT_SCALE,
  Skeleton,
  Text,
  cn,
} from "@vsolve/mobile-ui";
import {
  BROWSE_PAGE_SIZE,
  JOB_SORT_OPTIONS,
  jobCategoryKey,
  jobFilterParams,
  jobSortParam,
  toggleJobFilter,
} from "@vsolve/query/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  FileCheck2,
  Heart,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { DesktopSiteFooter } from "@/features/session/view/desktop-site-footer";
import { useVoiceInput, voicePlaceholder, VoiceMessage, VoiceMicButton } from "@/features/voice";
import { useSavedItems } from "../../stays/use-saved-items";
import {
  fetchJobOptions,
  fetchListing,
  fetchListings,
  fetchMyApplications,
  type Listing,
} from "../queries";
import { fetchJobsForYou, fetchMyJobProfile } from "../seeker-queries";
import { CATEGORY_TONE_CONFIGS } from "./desktop-career-tones";
import { DesktopJobApplyDrawer } from "./desktop-job-apply-drawer";
import { DesktopListingSidebar } from "./desktop-listing-sidebar";
import { DesktopOpportunityCard } from "./desktop-opportunity-card";

/** Desktop Careers browse screen matching the customer web portal at >= 1024px. */
export function DesktopListingsBrowse() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    service?: string;
    category?: string;
    apply?: string;
  }>();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const saved = useSavedItems("listing");

  const initService = params.service || params.category || "";
  const initialApplySlug = params.apply || "";

  // Draft and committed search inputs
  const [draftQuery, setDraftQuery] = useState("");
  const [draftLocation, setDraftLocation] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [appliedLocation, setAppliedLocation] = useState("");
  const [queryFocused, setQueryFocused] = useState(false);
  const [locFocused, setLocFocused] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState(initService);
  const [workModes, setWorkModes] = useState<string[]>([]);
  const [employmentTypes, setEmploymentTypes] = useState<string[]>([]);
  const [minSalary, setMinSalary] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState("latest");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [savedOnly, setSavedOnly] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [drawerListing, setDrawerListing] = useState<Listing | null>(null);
  const initialSlugCheckedRef = useRef(false);

  // `next` carries words newer than the draft state (voice).
  const handleSearchSubmit = useCallback(
    (next?: { query?: string; location?: string }) => {
      setAppliedQuery((next?.query ?? draftQuery).trim());
      setAppliedLocation((next?.location ?? draftLocation).trim());
      setLocFocused(false);
    },
    [draftLocation, draftQuery],
  );

  // Speech fills each box as it is heard and the finished words search at once.
  const queryVoice = useVoiceInput({
    onPartial: setDraftQuery,
    onFinal: (text) => {
      setDraftQuery(text);
      handleSearchSubmit({ query: text });
    },
  });
  const locationVoice = useVoiceInput({
    onPartial: setDraftLocation,
    onFinal: (text) => {
      setDraftLocation(text);
      handleSearchSubmit({ location: text });
    },
  });

  const handleToggleWorkMode = useCallback((mode: string) => {
    setWorkModes((prev) => toggleJobFilter(prev, mode));
  }, []);

  const handleToggleEmploymentType = useCallback((type: string) => {
    setEmploymentTypes((prev) => toggleJobFilter(prev, type));
  }, []);

  const clearAllFilters = useCallback(() => {
    setDraftQuery("");
    setDraftLocation("");
    setAppliedQuery("");
    setAppliedLocation("");
    setSelectedCategory("");
    setWorkModes([]);
    setEmploymentTypes([]);
    setMinSalary(undefined);
    setSort("latest");
    setSavedOnly(false);
  }, []);

  const hasActiveFilters = Boolean(
    appliedQuery ||
      appliedLocation ||
      selectedCategory ||
      workModes.length > 0 ||
      employmentTypes.length > 0 ||
      minSalary !== undefined ||
      savedOnly,
  );

  const filterParams = useMemo(
    () => jobFilterParams({ workModes, employmentTypes, minSalary }),
    [workModes, employmentTypes, minSalary],
  );

  const optionsQuery = useQuery({
    queryKey: ["job-options"],
    queryFn: fetchJobOptions,
    staleTime: 60 * 60_000,
  });

  const workModeOptions = optionsQuery.data?.work_modes ?? [];
  const employmentTypeOptions = optionsQuery.data?.job_types ?? [];

  const citySuggestions = useMemo(() => {
    const cities = optionsQuery.data?.cities ?? [];
    const needle = draftLocation.trim().toLowerCase();
    if (!needle) return cities.slice(0, 8);
    return cities.filter((c) => c.toLowerCase().includes(needle)).slice(0, 8);
  }, [draftLocation, optionsQuery.data?.cities]);

  const listingsQuery = useInfiniteQuery({
    queryKey: ["listings", appliedQuery, appliedLocation, filterParams, sort],
    queryFn: ({ pageParam }) =>
      fetchListings({
        q: appliedQuery || undefined,
        location: appliedLocation || undefined,
        sort: jobSortParam(sort),
        ...filterParams,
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

  const jobsForYouQuery = useQuery({
    queryKey: ["jobs-for-you"],
    queryFn: fetchJobsForYou,
    enabled: signedIn && Boolean(profileQuery.data),
  });

  useEffect(() => {
    if (initialApplySlug && !initialSlugCheckedRef.current) {
      initialSlugCheckedRef.current = true;
      fetchListing(initialApplySlug)
        .then((item) => setDrawerListing(item as Listing))
        .catch(() => {});
    }
  }, [initialApplySlug]);

  const applications = useMemo(() => applicationsQuery.data ?? [], [applicationsQuery.data]);
  const applicationStatusByListing = useMemo(() => {
    const map = new Map<string, string>();
    for (const app of applications) {
      const id = app.listing || app.listing_id;
      if (id) map.set(id, app.status);
    }
    return map;
  }, [applications]);
  const applicationsCount = applications.length;
  const savedCount = saved.ids.length;

  const jobsForYou = useMemo(
    () => (signedIn ? (jobsForYouQuery.data ?? []) : []),
    [jobsForYouQuery.data, signedIn],
  );
  const jobsForYouIds = useMemo(
    () => new Set(jobsForYou.map((row) => row.listing.id)),
    [jobsForYou],
  );

  const rawListings = useMemo(
    () => listingsQuery.data?.pages.flat() ?? [],
    [listingsQuery.data?.pages],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const listing of rawListings) {
      const key = jobCategoryKey(listing.job_category, listing.title);
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [rawListings]);

  const showSavedOnly = savedOnly && signedIn;
  const filteredListings = useMemo(() => {
    let list = rawListings;
    if (selectedCategory && selectedCategory !== "all") {
      list = list.filter(
        (listing) => jobCategoryKey(listing.job_category, listing.title) === selectedCategory,
      );
    }
    if (showSavedOnly) {
      list = list.filter((listing) => saved.isSaved(listing.id));
    } else if (jobsForYouIds.size > 0) {
      list = list.filter((listing) => !jobsForYouIds.has(listing.id));
    }
    return list;
  }, [jobsForYouIds, rawListings, saved, selectedCategory, showSavedOnly]);

  const selectedCategoryLabel =
    selectedCategory && selectedCategory in CATEGORY_TONE_CONFIGS
      ? CATEGORY_TONE_CONFIGS[selectedCategory as keyof typeof CATEGORY_TONE_CONFIGS].label
      : "";

  const currentSortLabel =
    JOB_SORT_OPTIONS.find((opt) => opt.value === sort)?.label ?? JOB_SORT_OPTIONS[0].label;

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerClassName="min-h-screen justify-between"
      showsVerticalScrollIndicator
      keyboardShouldPersistTaps="handled"
    >
      <View className="mx-auto w-full max-w-6xl gap-6 px-4 pb-12 pt-6 sm:px-6 lg:px-8">
        {/* Top Bar: Back to Home + Saved / My Applications */}
        <View className="flex-row flex-wrap items-center justify-between gap-3">
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Back to Home"
            onPress={() => router.push("/")}
            className="min-h-[38px] flex-row items-center gap-1.5 rounded-lg px-2 cursor-pointer"
          >
            <ArrowLeft size={16} color={COLOR_TOKENS.textSecondary} />
            <Text className="text-sm font-bold text-text-secondary">Back to Home</Text>
          </Pressable>

          {signedIn ? (
            <View className="flex-row items-center gap-2">
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: showSavedOnly }}
                accessibilityLabel={`Saved (${savedCount})`}
                onPress={() => setSavedOnly((prev) => !prev)}
                className={cn(
                  "min-h-[38px] flex-row items-center gap-1.5 rounded-xl border px-3.5 py-1.5 cursor-pointer",
                  showSavedOnly
                    ? "border-danger-line bg-danger-surface"
                    : "border-line bg-surface hover:bg-canvas",
                )}
              >
                <Heart size={14} color={COLOR_TOKENS.danger} fill={COLOR_TOKENS.danger} />
                <Text className="text-xs font-bold text-text">Saved ({savedCount})</Text>
              </Pressable>

              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`My Applications (${applicationsCount})`}
                onPress={() => router.push("/listings/my-applications" as never)}
                className="min-h-[38px] flex-row items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-1.5 hover:bg-canvas cursor-pointer"
              >
                <FileCheck2 size={14} color={COLOR_TOKENS.successText} />
                <Text className="text-xs font-bold text-text">
                  My Applications ({applicationsCount})
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {/* Hero Card */}
        <View
          style={{ zIndex: 40 }}
          className="rounded-[20px] border border-line bg-surface p-8 shadow-sm"
        >
          <Text
            accessibilityRole="header"
            className="text-3xl font-extrabold leading-tight tracking-tight text-text"
          >
            Find verified jobs across Telangana &amp; Andhra Pradesh
          </Text>
          <Text className="mt-1.5 max-w-2xl text-base text-text-secondary">
            Apply directly to verified local businesses, clinics, shops and tech teams.
          </Text>

          {/* 2-Field Integrated Search Bar */}
          <View
            style={{ zIndex: 40 }}
            className="mt-5 flex-row items-center gap-2 rounded-2xl border border-line bg-canvas p-2"
          >
            <View style={{ flex: 1.4, minWidth: 0 }}>
              <View
                className={cn(
                  "min-h-[46px] flex-row items-center gap-2.5 rounded-xl border bg-surface pl-3.5 pr-1.5",
                  queryFocused ? "border-navy-900" : "border-line",
                )}
              >
                <Search size={16} color={COLOR_TOKENS.textMuted} />
                <TextInput
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  value={draftQuery}
                  onChangeText={setDraftQuery}
                  onFocus={() => setQueryFocused(true)}
                  onBlur={() => setQueryFocused(false)}
                  onSubmitEditing={() => handleSearchSubmit()}
                  returnKeyType="search"
                  placeholder={voicePlaceholder(queryVoice.listening, "Job title or skill — Tally, Nurse, Full Stack", "electrician")}
                  placeholderTextColor={COLOR_TOKENS.textMuted}
                  accessibilityLabel="Job title or skill"
                  className="min-w-0 flex-1 bg-transparent p-0 text-sm font-semibold text-text focus:outline-none"
                />
                <VoiceMicButton voice={queryVoice} size="sm" />
              </View>
              <VoiceMessage voice={queryVoice} className="px-1" />
            </View>

            <View style={{ flex: 1, minWidth: 0, zIndex: 50 }} className="relative">
              <View
                className={cn(
                  "min-h-[46px] flex-row items-center gap-2.5 rounded-xl border bg-surface pl-3.5 pr-1.5",
                  locFocused ? "border-navy-900" : "border-line",
                )}
              >
                <MapPin size={16} color={COLOR_TOKENS.textMuted} />
                <TextInput
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  value={draftLocation}
                  onChangeText={setDraftLocation}
                  onFocus={() => setLocFocused(true)}
                  onBlur={() => setTimeout(() => setLocFocused(false), 150)}
                  onSubmitEditing={() => handleSearchSubmit()}
                  returnKeyType="search"
                  placeholder={voicePlaceholder(locationVoice.listening, "City or district — Hyderabad, Suryapet...", "Hyderabad")}
                  placeholderTextColor={COLOR_TOKENS.textMuted}
                  accessibilityLabel="City or district"
                  className="min-w-0 flex-1 bg-transparent p-0 text-sm font-semibold text-text focus:outline-none"
                />
                <VoiceMicButton voice={locationVoice} size="sm" />
              </View>
              <VoiceMessage voice={locationVoice} className="px-1" />

              {locFocused && citySuggestions.length > 0 ? (
                <View className="absolute left-0 right-0 top-[50px] z-50 rounded-xl border border-line bg-surface py-1 shadow-lg">
                  {citySuggestions.map((city) => (
                    <Pressable
                      key={city}
                      accessibilityRole="button"
                      onPress={() => {
                        setDraftLocation(city);
                        setAppliedLocation(city);
                        setAppliedQuery(draftQuery.trim());
                        setLocFocused(false);
                      }}
                      className="flex-row items-center gap-2 px-3 py-2 hover:bg-canvas cursor-pointer"
                    >
                      <MapPin size={13} color={COLOR_TOKENS.textMuted} />
                      <Text className="text-sm font-medium text-text">{city}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search jobs"
              onPress={() => handleSearchSubmit()}
              className="min-h-[46px] shrink-0 items-center justify-center rounded-xl bg-action px-6 shadow-xs hover:bg-action-hover active:bg-action-active cursor-pointer"
            >
              <Text className="text-sm font-extrabold text-action-text">
                {listingsQuery.isFetching ? "Searching…" : "Search jobs"}
              </Text>
            </Pressable>
          </View>

          {/* Trust Verification Strip */}
          <View className="mt-4 flex-row flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-3.5">
            <View className="flex-row items-center gap-1.5">
              <ShieldCheck size={16} color={COLOR_TOKENS.successText} />
              <Text className="text-xs font-bold text-text-secondary">
                Every employer phone &amp; ID verified
              </Text>
            </View>
            <View className="flex-row items-center gap-1.5">
              <Check size={16} color={COLOR_TOKENS.successText} />
              <Text className="text-xs font-bold text-text-secondary">
                Apply direct — employer calls you
              </Text>
            </View>
            <View className="flex-row items-center gap-1.5">
              <Check size={16} color={COLOR_TOKENS.successText} />
              <Text className="text-xs font-bold text-text-secondary">
                Free for candidates, always
              </Text>
            </View>
          </View>
        </View>

        {/* Split-Browse 2-Column Layout */}
        <View style={{ zIndex: 20 }} className="flex-row items-start gap-6">
          {/* Left Sidebar */}
          <DesktopListingSidebar
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            workModes={workModes}
            workModeOptions={workModeOptions}
            onToggleWorkMode={handleToggleWorkMode}
            employmentTypes={employmentTypes}
            employmentTypeOptions={employmentTypeOptions}
            onToggleEmploymentType={handleToggleEmploymentType}
            minSalary={minSalary}
            onSelectMinSalary={setMinSalary}
            categoryCounts={categoryCounts}
            totalCount={rawListings.length}
            onResetAll={clearAllFilters}
            hasActiveFilters={hasActiveFilters}
          />

          {/* Right Column: Recommendations + Feed */}
          <View style={{ zIndex: 20 }} className="min-w-0 flex-1 gap-6">
            {/* Candidate Profile Banner / Jobs For You */}
            {signedIn && !profileQuery.isLoading ? (
              !profileQuery.data ? (
                <View className="flex-row items-center justify-between gap-4 rounded-card border border-action-line bg-action-surface/40 p-5">
                  <View className="min-w-0 flex-1 flex-row items-start gap-3">
                    <View className="mt-0.5 shrink-0">
                      <UserRound size={20} color={COLOR_TOKENS.action} />
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className="text-base font-bold text-text">
                        Make your job profile once
                      </Text>
                      <Text className="text-sm text-text-secondary">
                        Tap the jobs and skills you have. We&apos;ll show matching jobs and you can apply in one tap.
                      </Text>
                    </View>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Create profile"
                    onPress={() => router.push("/listings/profile" as never)}
                    className="min-h-11 shrink-0 items-center justify-center rounded-control bg-action px-5 hover:bg-action-hover active:bg-action-active cursor-pointer"
                  >
                    <Text className="text-sm font-bold text-action-text">Create profile</Text>
                  </Pressable>
                </View>
              ) : jobsForYou.length > 0 ? (
                <View className="gap-3">
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row items-center gap-2">
                      <Sparkles size={20} color={COLOR_TOKENS.action} />
                      <Text className="text-lg font-extrabold text-text">Jobs for you</Text>
                    </View>
                    <Pressable
                      accessibilityRole="link"
                      onPress={() => router.push("/listings/profile" as never)}
                      className="cursor-pointer"
                    >
                      <Text className="text-sm font-bold text-text">Edit profile</Text>
                    </Pressable>
                  </View>

                  <View className="gap-3.5">
                    {jobsForYou.map(({ listing, match }) => (
                      <DesktopOpportunityCard
                        key={listing.id}
                        listing={listing}
                        density={density}
                        isSaved={saved.isSaved(listing.id)}
                        isApplied={applicationStatusByListing.has(listing.id)}
                        onToggleSaved={saved.toggle}
                        onApply={setDrawerListing}
                        match={match}
                      />
                    ))}
                  </View>
                </View>
              ) : null
            ) : null}

            {/* Main Feed */}
            <View>
              {/* Feed Toolbar */}
              <View
                style={{ zIndex: 30 }}
                className="mb-3.5 flex-row flex-wrap items-center justify-between gap-3"
              >
                <Text accessibilityLiveRegion="polite" className="text-sm font-bold text-text">
                  Showing{" "}
                  <Text className="text-sm font-bold text-action-strong">
                    {filteredListings.length}
                  </Text>{" "}
                  {filteredListings.length === 1 ? "job" : "jobs"}
                  {selectedCategoryLabel ? ` in ${selectedCategoryLabel}` : ""}
                  {appliedLocation ? ` around ${appliedLocation}` : ""}
                </Text>

                <View className="flex-row items-center gap-3">
                  {/* Density Segment Toggle */}
                  <View
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Card density"
                    className="flex-row rounded-xl border border-line bg-surface p-0.5"
                  >
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: density === "comfortable" }}
                      onPress={() => setDensity("comfortable")}
                      className={cn(
                        "rounded-lg px-3 py-1 cursor-pointer",
                        density === "comfortable" ? "bg-navy-900" : "",
                      )}
                    >
                      <Text
                        className={cn(
                          "text-xs font-bold",
                          density === "comfortable" ? "text-white" : "text-text-muted",
                        )}
                      >
                        Comfortable
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: density === "compact" }}
                      onPress={() => setDensity("compact")}
                      className={cn(
                        "rounded-lg px-3 py-1 cursor-pointer",
                        density === "compact" ? "bg-navy-900" : "",
                      )}
                    >
                      <Text
                        className={cn(
                          "text-xs font-bold",
                          density === "compact" ? "text-white" : "text-text-muted",
                        )}
                      >
                        Compact
                      </Text>
                    </Pressable>
                  </View>

                  {/* Sort Dropdown */}
                  <View style={{ zIndex: 40 }} className="relative flex-row items-center gap-1.5">
                    <Text className="text-xs font-bold text-text-secondary">Sort by</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Sort by: ${currentSortLabel}`}
                      onPress={() => setSortMenuOpen((open) => !open)}
                      className="flex-row items-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 py-1.5 cursor-pointer"
                    >
                      <Text className="text-xs font-bold text-text">{currentSortLabel}</Text>
                      <ChevronDown size={14} color={COLOR_TOKENS.textSecondary} />
                    </Pressable>

                    {sortMenuOpen ? (
                      <View className="absolute right-0 top-9 z-50 w-44 rounded-xl border border-line bg-surface p-1 shadow-lg">
                        {JOB_SORT_OPTIONS.map((opt) => {
                          const selected = sort === opt.value;
                          return (
                            <Pressable
                              key={opt.value}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              onPress={() => {
                                setSort(opt.value);
                                setSortMenuOpen(false);
                              }}
                              className={cn(
                                "flex-row items-center justify-between rounded-lg px-3 py-2 cursor-pointer",
                                selected ? "bg-action-surface" : "hover:bg-canvas",
                              )}
                            >
                              <Text
                                className={cn(
                                  "text-xs",
                                  selected ? "font-bold text-action-strong" : "font-semibold text-text",
                                )}
                              >
                                {opt.label}
                              </Text>
                              {selected ? (
                                <Check size={14} color={COLOR_TOKENS.actionStrong} />
                              ) : null}
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>

              {/* Error State */}
              {listingsQuery.isError ? (
                <ErrorState
                  title="Could not load job listings"
                  message={
                    listingsQuery.error.message ||
                    "An unexpected error occurred while fetching listings."
                  }
                  onAction={() => void listingsQuery.refetch()}
                />
              ) : listingsQuery.isLoading ? (
                <View className="gap-3.5">
                  {[1, 2, 3, 4].map((n) => (
                    <Skeleton key={n} className="h-32 rounded-2xl border border-line" />
                  ))}
                </View>
              ) : filteredListings.length === 0 ? (
                <EmptyState
                  title={
                    selectedCategoryLabel
                      ? `No jobs found in ${selectedCategoryLabel}`
                      : "No career listings match these filters"
                  }
                  description="Try adjusting your keywords, selecting a different city, or resetting the filters."
                  action={
                    <Pressable
                      accessibilityRole="button"
                      onPress={clearAllFilters}
                      className="items-center justify-center rounded-xl bg-navy-900 px-4 py-2 cursor-pointer"
                    >
                      <Text className="text-xs font-bold text-white">Reset all filters</Text>
                    </Pressable>
                  }
                />
              ) : (
                <View className="gap-3.5">
                  {filteredListings.map((listing) => (
                    <DesktopOpportunityCard
                      key={listing.id}
                      listing={listing}
                      density={density}
                      isSaved={saved.isSaved(listing.id)}
                      isApplied={applicationStatusByListing.has(listing.id)}
                      onToggleSaved={saved.toggle}
                      onApply={setDrawerListing}
                    />
                  ))}
                </View>
              )}

              {/* Pagination */}
              {!listingsQuery.isLoading && !listingsQuery.isError && listingsQuery.hasNextPage ? (
                <View className="mt-4">
                  <Pressable
                    accessibilityRole="button"
                    disabled={listingsQuery.isFetchingNextPage}
                    onPress={() => void listingsQuery.fetchNextPage()}
                    className="min-h-11 items-center justify-center rounded-xl border border-line bg-surface hover:bg-canvas cursor-pointer"
                  >
                    <Text className="text-sm font-bold text-text">
                      {listingsQuery.isFetchingNextPage ? "Loading…" : "Show more jobs"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </View>

      <DesktopJobApplyDrawer
        listing={drawerListing}
        isSaved={drawerListing ? saved.isSaved(drawerListing.id) : false}
        isApplied={drawerListing ? applicationStatusByListing.has(drawerListing.id) : false}
        appliedStatus={
          drawerListing ? applicationStatusByListing.get(drawerListing.id) : undefined
        }
        onToggleSaved={saved.toggle}
        onClose={() => setDrawerListing(null)}
      />

      <DesktopSiteFooter />
    </ScrollView>
  );
}
