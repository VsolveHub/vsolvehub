"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  BROWSE_PAGE_SIZE,
  isLiveApplication,
  jobFilterParams,
  jobSortParam,
  useBrowseList,
  type JobFilters,
} from "@vsolve/query";
import {
  ArrowLeft,
  Check,
  FileCheck2,
  Heart,
  MapPin,
  Search,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { EmptyState, ErrorState, LoadMore, Skeleton, useHydrated } from "@vsolve/ui";

import { useSavedItems } from "@/features/part-a";
import { useVoiceInput, voicePlaceholder, VoiceMessage, VoiceMicButton } from "@/features/voice";
import {
  fetchJobOptions,
  fetchListing,
  fetchListings,
  fetchMyApplicationsPage,
  type Listing,
} from "@/features/listings/queries";
import { ListingOpportunityCard } from "@/features/listings/listing-opportunity-card";
import {
  CATEGORY_TONE_CONFIGS,
  JobApplyDrawer,
  JobsForYou,
  ListingSidebarFilters,
  resolveCategoryTone,
} from "@/features/listings/view";
import { PhoneJobCard } from "@/features/listings/view/phone-job-card";
import { PhoneJobsControls } from "@/features/listings/view/phone-jobs-controls";
import {
  fetchJobsForYou,
  fetchMyJobProfile,
  type JobMatch,
} from "@/features/listings/seeker-queries";
import { useCustomerSession } from "@/features/session/queries";

const CITIES = [
  "Hyderabad",
  "Secunderabad",
  "Warangal",
  "Karimnagar",
  "Nizamabad",
  "Khammam",
  "Mahbubnagar",
  "Nalgonda",
  "Siddipet",
  "Suryapet",
  "Adilabad",
  "Mancherial",
  "Ramagundam",
  "Sangareddy",
];

/** Dedicated search bar with isolated input state to prevent typing lag */
function HeroSearchBar({
  initialQuery = "",
  initialLocation = "",
  onSearch,
  isFetching = false,
}: {
  initialQuery?: string;
  initialLocation?: string;
  onSearch: (q: string, loc: string) => void;
  isFetching?: boolean;
}) {
  const [q, setQ] = useState(initialQuery);
  const [loc, setLoc] = useState(initialLocation);
  // Speech fills each box as it is heard; the finished words search at once.
  const queryVoice = useVoiceInput({
    onPartial: setQ,
    onFinal: (text) => {
      setQ(text);
      onSearch(text.trim(), loc.trim());
    },
  });
  const locationVoice = useVoiceInput({
    onPartial: setLoc,
    onFinal: (text) => {
      setLoc(text);
      onSearch(q.trim(), text.trim());
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearch(q.trim(), loc.trim());
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-5 grid grid-cols-1 md:grid-cols-[1.4fr_1fr_auto] gap-2 rounded-2xl border border-[#E8E3DE] bg-[#FAF9F7] p-2"
    >
      <div className="relative">
        <label className="flex items-center gap-2.5 rounded-xl border border-[#E8E3DE] bg-white pl-3.5 pr-1.5 min-h-[46px] focus-within:border-[#15264D] focus-within:ring-2 focus-within:ring-[#15264D]/10 transition">
          <Search className="size-4 text-[#5F6B7E] shrink-0" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={voicePlaceholder(queryVoice.listening, "Job title or skill — Tally, Nurse, Full Stack", "electrician")}
            className="w-full min-w-0 bg-transparent text-sm font-semibold text-[#15264D] placeholder-[#5F6B7E] outline-none"
          />
          <VoiceMicButton voice={queryVoice} className="size-8" />
        </label>
        <VoiceMessage voice={queryVoice} />
      </div>

      <div className="relative">
        <label className="flex items-center gap-2.5 rounded-xl border border-[#E8E3DE] bg-white pl-3.5 pr-1.5 min-h-[46px] focus-within:border-[#15264D] focus-within:ring-2 focus-within:ring-[#15264D]/10 transition">
          <MapPin className="size-4 text-[#5F6B7E] shrink-0" />
          <input
            list="telangana-cities"
            value={loc}
            onChange={(e) => setLoc(e.target.value)}
            placeholder={voicePlaceholder(locationVoice.listening, "City or district — Hyderabad, Suryapet...", "Hyderabad")}
            className="w-full min-w-0 bg-transparent text-sm font-semibold text-[#15264D] placeholder-[#5F6B7E] outline-none"
          />
          <VoiceMicButton voice={locationVoice} className="size-8" />
          <datalist id="telangana-cities">
            {CITIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <VoiceMessage voice={locationVoice} />
      </div>

      <button
        type="submit"
        className="inline-flex items-center justify-center min-h-[46px] px-6 rounded-xl bg-[#FF7900] hover:bg-[#ff8a1f] active:bg-[#e66d00] text-sm font-extrabold text-[#15264D] shadow-xs transition"
      >
        {isFetching ? "Searching…" : "Search jobs"}
      </button>
    </form>
  );
}

function ListingsBrowseContent() {
  const customerSession = useCustomerSession();
  // The server renders signed out, so the first client render must too.
  const hydrated = useHydrated();
  const session = { isAuthenticated: hydrated && customerSession.isAuthenticated };
  const searchParams = useSearchParams();
  const saved = useSavedItems("listing");

  const initService = searchParams.get("service") ?? "";
  const initialApplySlug = searchParams.get("apply") ?? "";

  const [appliedQuery, setAppliedQuery] = useState("");
  const [appliedLocation, setAppliedLocation] = useState("");
  const [selectedCategory, setSelectedCategory] = useState(initService);

  // Filter state sets
  const [workModes, setWorkModes] = useState<string[]>([]);
  const [employmentTypes, setEmploymentTypes] = useState<string[]>([]);
  const [minSalary, setMinSalary] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState("latest");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");

  // Drawer state
  const [drawerListing, setDrawerListing] = useState<Listing | null>(null);
  const initialSlugCheckedRef = useRef(false);

  // Toggle filter handlers
  const handleToggleWorkMode = useCallback((mode: string) => {
    setWorkModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode],
    );
  }, []);

  const handleToggleEmploymentType = useCallback((type: string) => {
    setEmploymentTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type],
    );
  }, []);

  const handleSearchCommit = useCallback((q: string, loc: string) => {
    setAppliedQuery(q);
    setAppliedLocation(loc);
  }, []);

  const handleSelectCategory = useCallback((value: string) => {
    setSelectedCategory(value);
  }, []);

  const clearAllFilters = useCallback(() => {
    setAppliedQuery("");
    setAppliedLocation("");
    setSelectedCategory("");
    setWorkModes([]);
    setEmploymentTypes([]);
    setMinSalary(undefined);
    setSort("latest");
  }, []);

  const hasActiveFilters = Boolean(
    appliedQuery ||
      appliedLocation ||
      selectedCategory ||
      workModes.length > 0 ||
      employmentTypes.length > 0 ||
      minSalary !== undefined,
  );

  const filterParams = useMemo(
    () => jobFilterParams({ workModes, employmentTypes, minSalary }),
    [workModes, employmentTypes, minSalary],
  );

  // The filter choices, their wording and the cities are the server's.
  const optionsQuery = useQuery({
    queryKey: ["job-options"],
    queryFn: fetchJobOptions,
    staleTime: 60 * 60_000,
  });
  const workModeOptions = optionsQuery.data?.work_modes ?? [];
  const employmentTypeOptions = optionsQuery.data?.job_types ?? [];

  // Browse list query - fetches jobs matching search query, location, employment type, work mode, salary, and sort
  const {
    items: rawListings,
    isLoading,
    isFetching,
    error,
    hasMore,
    loadMore,
    loadingMore,
    refetch,
  } = useBrowseList(
    [
      "listings",
      appliedQuery,
      appliedLocation,
      filterParams,
      sort,
    ],
    (offset, limit) =>
      fetchListings({
        q: appliedQuery,
        location: appliedLocation,
        sort: jobSortParam(sort),
        ...filterParams,
        limit,
        offset,
      }),
  );

  // Applications query to track applied jobs
  const myApplicationsQuery = useQuery({
    queryKey: ["my-listing-applications"],
    queryFn: () => fetchMyApplicationsPage(undefined),
    enabled: session.isAuthenticated,
    staleTime: 60_000,
  });

  const appliedListingIds = useMemo(() => {
    const list = (myApplicationsQuery.data?.results ?? []) as Array<{ listing?: string; status?: string }>;
    return new Set(
      list
        .filter(isLiveApplication)
        .map((r) => r.listing)
        .filter((id): id is string => Boolean(id)),
    );
  }, [myApplicationsQuery.data]);

  const applicationsCount = myApplicationsQuery.data?.results?.length ?? 0;
  const savedCount = saved.ids?.length ?? 0;

  // Jobs For You recommendations
  const profileQuery = useQuery({
    queryKey: ["my-job-profile"],
    queryFn: fetchMyJobProfile,
    enabled: session.isAuthenticated,
  });

  const jobsForYouQuery = useQuery({
    queryKey: ["jobs-for-you"],
    queryFn: fetchJobsForYou,
    enabled: session.isAuthenticated && Boolean(profileQuery.data),
  });

  const jobsForYou = useMemo(() => {
    return jobsForYouQuery.data ?? [];
  }, [jobsForYouQuery.data]);

  const jobsForYouIds = useMemo(() => {
    return new Set(jobsForYou.map((item) => item.listing.id));
  }, [jobsForYou]);

  // Compute persistent category facet counts from loaded items for sidebar
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const listing of rawListings) {
      const tone = resolveCategoryTone(listing.job_category, listing.title);
      counts[tone.key] = (counts[tone.key] || 0) + 1;
    }
    return counts;
  }, [rawListings]);

  // Client-side category filtering against selected category + deduplication against "Jobs for you"
  const filteredListings = useMemo(() => {
    let list = rawListings;
    if (selectedCategory && selectedCategory !== "all") {
      list = list.filter((listing) => {
        const tone = resolveCategoryTone(listing.job_category, listing.title);
        return tone.key === selectedCategory;
      });
    }
    // Deduplicate: exclude any jobs currently displayed in "Jobs for you"
    if (jobsForYouIds.size > 0) {
      list = list.filter((listing) => !jobsForYouIds.has(listing.id));
    }
    return list;
  }, [rawListings, selectedCategory, jobsForYouIds]);

  // Phone layout only: the Saved button narrows the loaded jobs to the saved ones.
  // Saved jobs are kept on the device, so this works signed out too.
  const [showSavedOnly, setSavedOnly] = useState(false);
  const phoneListings = showSavedOnly
    ? rawListings.filter(
        (listing) =>
          saved.isSaved(listing.id) &&
          (!selectedCategory ||
            resolveCategoryTone(listing.job_category, listing.title).key === selectedCategory),
      )
    : filteredListings;

  // The filter sheet says how many jobs its unapplied choices would show.
  const [draftFilters, setDraftFilters] = useState<JobFilters | null>(null);
  const draftQuery = useQuery({
    queryKey: ["listings-draft", appliedQuery, appliedLocation, draftFilters],
    queryFn: () =>
      fetchListings({
        q: appliedQuery,
        location: appliedLocation,
        ...jobFilterParams(draftFilters!),
        limit: BROWSE_PAGE_SIZE,
        offset: 0,
      }),
    enabled: draftFilters !== null,
    staleTime: 30_000,
  });
  // A full page means there are more than we counted, so no number is claimed.
  const draftCount =
    draftQuery.data && draftQuery.data.length < BROWSE_PAGE_SIZE
      ? draftQuery.data.filter(
          (listing) =>
            (!selectedCategory ||
              resolveCategoryTone(listing.job_category, listing.title).key === selectedCategory) &&
            (showSavedOnly ? saved.isSaved(listing.id) : !jobsForYouIds.has(listing.id)),
        ).length
      : null;

  // Category and Saved narrow the loaded pages only, so keep loading until one matches.
  const searchingMore =
    Boolean(selectedCategory || showSavedOnly) && phoneListings.length === 0 && hasMore && !error;
  useEffect(() => {
    if (searchingMore && !loadingMore) loadMore();
  }, [searchingMore, loadingMore, loadMore]);

  // Deep-linking: auto-open drawer if ?apply=slug is present on load
  useEffect(() => {
    if (initialApplySlug && !initialSlugCheckedRef.current) {
      initialSlugCheckedRef.current = true;
      fetchListing(initialApplySlug)
        .then((l) => setDrawerListing(l as unknown as Listing))
        .catch(() => {});
    }
  }, [initialApplySlug]);

  // Handle drawer open with URL update
  const handleOpenDrawer = useCallback((listing: Listing) => {
    setDrawerListing(listing);
    const url = new URL(window.location.href);
    url.searchParams.set("apply", listing.slug);
    window.history.replaceState({}, "", url.toString());
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setDrawerListing(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("apply");
    window.history.replaceState({}, "", url.toString());
  }, []);

  const phoneCard = (listing: Listing, match?: JobMatch) => (
    <PhoneJobCard
      key={listing.id}
      listing={listing}
      match={match}
      isSaved={saved.isSaved(listing.id)}
      isApplied={appliedListingIds.has(listing.id)}
      onToggleSaved={saved.toggle}
      onView={handleOpenDrawer}
    />
  );

  const needsProfile = session.isAuthenticated && !profileQuery.isLoading && !profileQuery.data;
  const phoneCards = phoneListings.map((listing: Listing) => phoneCard(listing));
  if (needsProfile && phoneCards.length > 0) {
    // After two jobs, so jobs are the first thing on the screen.
    phoneCards.splice(
      Math.min(2, phoneCards.length),
      0,
      <div
        key="job-profile"
        className="col-span-full flex items-center gap-3 rounded-2xl border border-action-line bg-action-surface px-3.5 py-3"
      >
        <UserRound className="size-5 shrink-0 text-[#B54700]" aria-hidden />
        <p className="min-w-0 text-[13px] font-bold text-text">
          Make your job profile once
          <span className="block text-xs font-medium text-text-secondary">
            See matching jobs and apply in one tap.
          </span>
        </p>
        <Link
          href="/listings/profile"
          className="ml-auto inline-flex min-h-11 shrink-0 items-center rounded-xl border border-line bg-surface px-3.5 text-[13px] font-bold text-text"
        >
          Create
        </Link>
      </div>,
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 sm:gap-6 px-4 pt-3 pb-12 sm:py-6">
      {/* Phone and tablet */}
      <div className="flex flex-col gap-3 pt-[env(safe-area-inset-top)] md:pt-0 lg:hidden">
        <PhoneJobsControls
          query={appliedQuery}
          onQueryChange={setAppliedQuery}
          location={appliedLocation}
          cities={optionsQuery.data?.cities ?? []}
          onLocationChange={setAppliedLocation}
          category={selectedCategory}
          onCategoryChange={handleSelectCategory}
          sort={sort}
          onSortChange={setSort}
          filters={{ workModes, employmentTypes, minSalary }}
          workModeOptions={workModeOptions}
          employmentTypeOptions={employmentTypeOptions}
          onFiltersChange={(next) => {
            setWorkModes(next.workModes);
            setEmploymentTypes(next.employmentTypes);
            setMinSalary(next.minSalary);
          }}
          draftCount={draftCount}
          onDraftChange={setDraftFilters}
          savedCount={savedCount}
          savedOnly={showSavedOnly}
          onToggleSavedOnly={() => setSavedOnly((on) => !on)}
          applicationsCount={applicationsCount}
        />

        {!showSavedOnly && session.isAuthenticated && profileQuery.data ? (
          <JobsForYou
            profile={profileQuery.data}
            isLoadingProfile={profileQuery.isLoading}
            jobs={jobsForYou}
            isLoadingJobs={jobsForYouQuery.isLoading}
            gridClassName="grid grid-cols-1 gap-3 min-[700px]:grid-cols-2"
            renderItem={({ listing, match }) => phoneCard(listing as unknown as Listing, match)}
          />
        ) : null}

        {isLoading || (error && rawListings.length === 0) ? null : (
          <p className="text-[13px] font-semibold text-text-secondary" aria-live="polite">
            Showing <span className="font-bold text-[#B54700]">{phoneListings.length}</span>{" "}
            {phoneListings.length === 1 ? "job" : "jobs"}
            {appliedLocation ? ` in ${appliedLocation}` : ""}
          </p>
        )}

        {isLoading || searchingMore ? (
          <div className="grid grid-cols-1 gap-3 min-[700px]:grid-cols-2">
            {[1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-44 rounded-[22px]" />
            ))}
          </div>
        ) : error && rawListings.length === 0 ? (
          <div role="alert">
            <EmptyState
              className="rounded-[20px] border-dashed"
              title="Could not load job listings"
              description="Check your connection and try again."
              action={
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-action px-5 text-[13px] font-extrabold text-action-text"
                >
                  Try again
                </button>
              }
            />
          </div>
        ) : phoneListings.length === 0 ? (
          <EmptyState
            className="rounded-[20px] border-dashed"
            title="No career listings match these filters"
            description="Try different keywords, another city, or reset the filters."
            action={
              <button
                type="button"
                onClick={() => {
                  setSavedOnly(false);
                  clearAllFilters();
                }}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-action px-5 text-[13px] font-extrabold text-action-text"
              >
                Reset all filters
              </button>
            }
          />
        ) : (
          <section className="grid grid-cols-1 gap-3 min-[700px]:grid-cols-2">{phoneCards}</section>
        )}

        <LoadMore hasMore={hasMore} loading={loadingMore} onLoadMore={loadMore} label="Show more jobs" />
      </div>

      {/* Desktop */}
      <div className="hidden flex-col gap-6 lg:flex">
      {/* Top Bar: Back to Home + Saved / My Applications counters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-[#46536A] hover:text-[#15264D] transition"
        >
          <ArrowLeft className="size-4" />
          <span>Back to Home</span>
        </Link>

        <div className="flex items-center gap-2">
          {session.isAuthenticated ? (
            <>
              <button
                type="button"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E8E3DE] bg-white px-3.5 py-1.5 text-xs font-bold text-[#15264D] hover:bg-[#FAF9F7] transition"
              >
                <Heart className="size-3.5 text-rose-500 fill-rose-500" />
                <span>Saved ({savedCount})</span>
              </button>

              <Link
                href="/listings/my-applications"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E8E3DE] bg-white px-3.5 py-1.5 text-xs font-bold text-[#15264D] hover:bg-[#FAF9F7] transition"
              >
                <FileCheck2 className="size-3.5 text-[#047857]" />
                <span>My Applications ({applicationsCount})</span>
              </Link>
            </>
          ) : null}
        </div>
      </div>

      {/* Hero Card */}
      <section className="rounded-[20px] border border-[#E8E3DE] bg-[#FFFFFF] p-6 sm:p-8 shadow-[0_1px_2px_rgba(21,38,77,.05),0_4px_14px_rgba(21,38,77,.05)]">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#15264D] tracking-tight leading-tight">
          Find verified jobs across Telangana &amp; Andhra Pradesh
        </h1>
        <p className="mt-1.5 text-sm sm:text-base text-[#46536A] max-w-2xl">
          Apply directly to verified local businesses, clinics, shops and tech teams.
        </p>

        {/* 2-Field Integrated Search Bar */}
        <HeroSearchBar
          initialQuery={appliedQuery}
          initialLocation={appliedLocation}
          onSearch={handleSearchCommit}
          isFetching={isFetching}
        />

        {/* Trust verification strip */}
        <div className="mt-4 pt-3.5 border-t border-[#E8E3DE] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-bold text-[#46536A]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-4 text-[#047857]" />
            Every employer phone &amp; ID verified
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Check className="size-4 text-[#047857]" />
            Apply direct — employer calls you
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Check className="size-4 text-[#047857]" />
            Free for candidates, always
          </span>
        </div>
      </section>

      {/* Split-Browse Grid Layout (Left: Sidebar, Right: Feed) */}
      <div className="grid grid-cols-1 lg:grid-cols-[272px_minmax(0,1fr)] gap-6 items-start">
        {/* Left Sidebar */}
        <ListingSidebarFilters
          selectedCategory={selectedCategory}
          onSelectCategory={handleSelectCategory}
          workModes={workModes}
          workModeOptions={workModeOptions}
          employmentTypeOptions={employmentTypeOptions}
          onToggleWorkMode={handleToggleWorkMode}
          employmentTypes={employmentTypes}
          onToggleEmploymentType={handleToggleEmploymentType}
          minSalary={minSalary}
          onSelectMinSalary={setMinSalary}
          categoryCounts={categoryCounts}
          totalCount={rawListings.length}
          onResetAll={clearAllFilters}
          hasActiveFilters={hasActiveFilters}
        />

        {/* Right Column: Feed & Controls */}
        <div className="min-w-0 flex flex-col gap-6">
          {/* Jobs For You personalized section for authenticated users */}
          {session.isAuthenticated ? (
            <JobsForYou
              profile={profileQuery.data}
              isLoadingProfile={profileQuery.isLoading}
              jobs={jobsForYou}
              isLoadingJobs={jobsForYouQuery.isLoading}
              density={density}
              appliedListingIds={appliedListingIds}
              onApply={handleOpenDrawer}
            />
          ) : null}

          {/* Main Feed Section: Showing X jobs */}
          <div>
            {/* Feed Toolbar: Live Count + Density Toggle + Sort Selector */}
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-bold text-[#15264D]">
              Showing <span className="text-[#B54700]">{filteredListings.length}</span>{" "}
              {filteredListings.length === 1 ? "job" : "jobs"}
              {selectedCategory && CATEGORY_TONE_CONFIGS[selectedCategory]
                ? ` in ${CATEGORY_TONE_CONFIGS[selectedCategory].label}`
                : ""}
              {appliedLocation ? ` around ${appliedLocation}` : ""}
            </p>

            <div className="flex items-center gap-3">
              {/* Density Segment Toggle */}
              <div
                className="hidden sm:inline-flex rounded-xl border border-[#E8E3DE] bg-white p-0.5"
                role="group"
                aria-label="Card density"
              >
                <button
                  type="button"
                  onClick={() => setDensity("comfortable")}
                  aria-pressed={density === "comfortable"}
                  className={`px-3 py-1 text-xs font-bold rounded-lg transition ${
                    density === "comfortable"
                      ? "bg-[#15264D] text-white"
                      : "text-[#5F6B7E] hover:text-[#15264D]"
                  }`}
                >
                  Comfortable
                </button>
                <button
                  type="button"
                  onClick={() => setDensity("compact")}
                  aria-pressed={density === "compact"}
                  className={`px-3 py-1 text-xs font-bold rounded-lg transition ${
                    density === "compact"
                      ? "bg-[#15264D] text-white"
                      : "text-[#5F6B7E] hover:text-[#15264D]"
                  }`}
                >
                  Compact
                </button>
              </div>

              {/* Sort Dropdown */}
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#46536A]">
                <label htmlFor="sort-dropdown">Sort by</label>
                <select
                  id="sort-dropdown"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  className="rounded-xl border border-[#E8E3DE] bg-white px-2.5 py-1.5 text-xs font-bold text-[#15264D] outline-none"
                >
                  <option value="latest">Latest posted</option>
                  <option value="pay">Pay: high to low</option>
                  <option value="relevant">Most relevant</option>
                </select>
              </div>
            </div>
          </div>

          {/* Error Notice */}
          {error ? (
            <ErrorState
              title="Could not load job listings"
              message={(error as Error).message || "An unexpected error occurred while fetching listings."}
            />
          ) : null}

          {/* Loading Skeleton */}
          {isLoading ? (
            <div className="grid gap-3.5">
              {[1, 2, 3, 4].map((n) => (
                <Skeleton key={n} className="h-32 rounded-2xl border border-[#E8E3DE]" />
              ))}
            </div>
          ) : null}

          {/* Empty State */}
          {!isLoading && filteredListings.length === 0 ? (
            <EmptyState
              title={
                selectedCategory && CATEGORY_TONE_CONFIGS[selectedCategory]
                  ? `No jobs found in ${CATEGORY_TONE_CONFIGS[selectedCategory].label}`
                  : "No career listings match these filters"
              }
              description="Try adjusting your keywords, selecting a different city, or resetting the filters."
              action={
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-[#15264D] text-xs font-bold text-white hover:bg-[#00112e] transition"
                >
                  Reset all filters
                </button>
              }
            />
          ) : null}

          {/* Opportunity Cards List: Whole card clickable, View details removed */}
          <section className="grid gap-3.5">
            {filteredListings.map((listing: Listing) => (
              <ListingOpportunityCard
                key={listing.id}
                listing={listing}
                density={density}
                isApplied={appliedListingIds.has(listing.id)}
                onApply={handleOpenDrawer}
              />
            ))}
          </section>

          {/* Pagination / Load More */}
          <div className="mt-4">
            <LoadMore
              hasMore={hasMore}
              loading={loadingMore}
              onLoadMore={loadMore}
              label="Show more jobs"
            />
          </div>
        </div>
      </div>
    </div>

      </div>

      {/* Right-Side Slide-Over Apply & Detail Drawer */}
      <JobApplyDrawer
        listing={drawerListing}
        isOpen={Boolean(drawerListing)}
        onClose={handleCloseDrawer}
        appliedListingIds={appliedListingIds}
      />
    </main>
  );
}

export default function ListingsBrowsePage() {
  return (
    <Suspense fallback={null}>
      <ListingsBrowseContent />
    </Suspense>
  );
}
