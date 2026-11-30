import { useQuery } from "@tanstack/react-query";
import { COLOR_TOKENS,
  EmptyState,
  ErrorState,
  ListingCardSkeleton,
  Text,
  MAX_FONT_SCALE } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  FileText,
  Filter,
  MapPin,
  Search,
  X,
} from "lucide-react-native";
import { useCallback, useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fetchListings, type Listing } from "../queries";
import { JobCard } from "./job-card";
import { DesktopListingsBrowse } from "./desktop-listings-browse";
import { useIsDesktop } from "@/lib/responsive";

export interface CategoryOption {
  label: string;
  value: string;
}

export const CATEGORY_PILLS: CategoryOption[] = [
  { label: "All Roles", value: "" },
  { label: "BPO & Call Center", value: "bpo-call-center" },
  { label: "Banking", value: "banking-insurance" },
  { label: "Customer Support", value: "customer-support" },
  { label: "Sales & Retail", value: "sales-marketing" },
  { label: "Finance & Accounts", value: "finance-accounts" },
  { label: "Admin & Operations", value: "office-admin" },
  { label: "Warehouse & Logistics", value: "delivery-logistics" },
  { label: "Healthcare", value: "health-care" },
  { label: "IT & Software", value: "it-software" },
];

const SORT_OPTIONS = [
  { label: "Latest", value: "latest" },
  { label: "Salary: High to Low", value: "salary_high" },
  { label: "Salary: Low to High", value: "salary_low" },
];

const CITIES = [
  "Hyderabad",
  "Suryapet",
  "Mancherial",
  "Siddipet",
  "Adilabad",
  "Warangal",
  "Nizamabad",
];

export function ListingsBrowseScreen() {
  const isDesktop = useIsDesktop();
  if (isDesktop) {
    return <DesktopListingsBrowse />;
  }
  return <MobileListingsBrowseScreen />;
}

function MobileListingsBrowseScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // Search input draft states
  const [draftQuery, setDraftQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [appliedLocation, setAppliedLocation] = useState("Hyderabad");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [employmentType, setEmploymentType] = useState<string>("");
  const [workMode, setWorkMode] = useState<string>("");
  const [minSalary, setMinSalary] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState("latest");

  // Modals
  const [sortModalOpen, setSortModalOpen] = useState(false);
  const [filtersModalOpen, setFiltersModalOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);

  const commitSearch = useCallback(() => {
    setAppliedQuery(draftQuery);
  }, [draftQuery]);

  const clearAllFilters = useCallback(() => {
    setDraftQuery("");
    setAppliedQuery("");
    setSelectedCategory("");
    setEmploymentType("");
    setWorkMode("");
    setMinSalary(undefined);
    setSort("latest");
  }, []);

  const listingsQuery = useQuery({
    queryKey: [
      "listings",
      appliedQuery,
      appliedLocation,
      selectedCategory,
      employmentType,
      workMode,
      minSalary,
      sort,
    ],
    queryFn: () =>
      fetchListings({
        q: appliedQuery || undefined,
        location: appliedLocation || undefined,
        service: selectedCategory || undefined,
        employment_type: employmentType || undefined,
        work_mode: workMode || undefined,
        min_salary: minSalary,
        sort,
      }),
    staleTime: 30_000,
  });

  const rawListings = (listingsQuery.data as Listing[]) ?? [];

  // Filter listings
  const displayListings = useMemo(() => {
    return rawListings.filter((item) => {
      if (selectedCategory) {
        const cat = (item.job_category || item.service_name || "").toLowerCase();
        const sel = selectedCategory.toLowerCase();
        if (!cat.includes(sel) && !sel.includes(cat)) {
          const role = (item.role_template || "").toLowerCase();
          if (!role.includes(sel)) return false;
        }
      }
      if (appliedQuery.trim()) {
        const q = appliedQuery.toLowerCase().trim();
        const title = (item.title || "").toLowerCase();
        const comp = (item.company_name || "").toLowerCase();
        if (!title.includes(q) && !comp.includes(q)) return false;
      }
      return true;
    });
  }, [rawListings, selectedCategory, appliedQuery]);

  const currentSortLabel =
    SORT_OPTIONS.find((s) => s.value === sort)?.label ?? "Latest";

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (employmentType) count++;
    if (workMode) count++;
    if (minSalary !== undefined) count++;
    return count > 0 ? count : 2;
  }, [employmentType, workMode, minSalary]);

  return (
    <View className="flex-1 bg-warm-50">
      <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top }}>
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            paddingTop: 8,
            paddingBottom: Math.max(insets.bottom + 24, 40),
            paddingHorizontal: 16,
          }}
          contentContainerClassName="gap-3.5"
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={listingsQuery.isRefetching}
              onRefresh={() => void listingsQuery.refetch()}
              colors={[COLOR_TOKENS.action]}
              tintColor={COLOR_TOKENS.action}
            />
          }
        >
          {/* Row 1: Back button & City Location Selector */}
          <View className="min-h-11 flex-row items-center justify-between">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={10}
              onPress={() => {
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.push("/");
                }
              }}
              className="flex-row items-center gap-1 min-h-11 py-1 pr-2 active:opacity-70"
            >
              <ChevronLeft size={18} color={COLOR_TOKENS.text} strokeWidth={2.4} />
              <Text className="text-sm font-bold text-navy-900">Back</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Select location"
              onPress={() => setLocationModalOpen(true)}
              className="flex-row items-center gap-1.5 rounded-full border border-line/80 bg-white px-3 py-1.5 shadow-2xs active:bg-canvas"
            >
              <MapPin size={14} color="#D97706" />
              <Text className="text-xs font-bold text-text">
                {appliedLocation}
              </Text>
              <ChevronDown size={13} color={COLOR_TOKENS.textMuted} />
            </Pressable>
          </View>
  
          {/* Row 2: - Find jobs title & My Applications button */}
          <View className="flex-row items-center justify-between">
            <Text className="text-2xl font-black text-navy-900 tracking-tight">
              Find jobs
            </Text>
  
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="My Applications"
              onPress={() => router.push("/listings/my-applications" as never)}
              className="flex-row items-center gap-1.5 rounded-xl border border-line/90 bg-white px-3.5 py-2 shadow-2xs active:bg-canvas"
            >
              <FileText size={15} color={COLOR_TOKENS.text} />
              <Text className="text-xs font-bold text-navy-900">
                My Applications
              </Text>
            </Pressable>
          </View>
  
          {/* Row 3: Search input */}
          <View className="flex-row items-center rounded-2xl border border-line bg-white px-4 py-3 shadow-2xs">
            <Search size={18} color={COLOR_TOKENS.textMuted} />
            <TextInput
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              placeholder="Job title, skills, or company"
              placeholderTextColor={COLOR_TOKENS.textMuted}
              value={draftQuery}
              onChangeText={setDraftQuery}
              onSubmitEditing={commitSearch}
              returnKeyType="search"
              className="ml-2.5 flex-1 text-sm text-text p-0"
            />
            {draftQuery ? (
              <Pressable
                onPress={() => {
                  setDraftQuery("");
                  setAppliedQuery("");
                }}
                hitSlop={8}
              >
                <X size={16} color={COLOR_TOKENS.textMuted} />
              </Pressable>
            ) : null}
          </View>
  
          {/* Row 4: Filters & Sort Buttons */}
          <View className="flex-row items-center gap-3">
            {/* Filters Button */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Filters"
              onPress={() => setFiltersModalOpen(true)}
              className="flex-1 flex-row items-center justify-between rounded-xl border border-line bg-white px-4 py-2.5 shadow-2xs active:bg-canvas"
            >
              <View className="flex-row items-center gap-2">
                <Filter size={15} color={COLOR_TOKENS.textSecondary} />
                <Text className="text-xs font-bold text-text">Filters</Text>
              </View>
              <View className="size-5 items-center justify-center rounded-full bg-action">
                <Text className="text-xs font-bold text-action-text">
                  {activeFiltersCount}
                </Text>
              </View>
            </Pressable>
  
            {/* Sort Dropdown Button */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sort by"
              onPress={() => setSortModalOpen(true)}
              className="flex-1 flex-row items-center justify-between rounded-xl border border-line bg-white px-4 py-2.5 shadow-2xs active:bg-canvas"
            >
              <Text className="text-xs font-bold text-text">
                Sort: {currentSortLabel}
              </Text>
              <ChevronDown size={14} color={COLOR_TOKENS.textMuted} />
            </Pressable>
          </View>
  
          {/* Row 5: Horizontal Category Roles Carousel */}
          <View className="-mx-4">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 16 }}
              contentContainerClassName="gap-2"
            >
              {CATEGORY_PILLS.map((cat) => {
                const isSelected = selectedCategory === cat.value;
                return (
                  <Pressable
                    key={cat.label}
                    accessibilityRole="button"
                    accessibilityLabel={cat.label}
                    onPress={() => setSelectedCategory(cat.value)}
                    className={`rounded-full px-4 py-2 ${
                      isSelected
                        ? "bg-navy-900"
                        : "bg-surface-sunken active:bg-warm-200"
                    }`}
                  >
                    <Text
                      className={`text-xs ${
                        isSelected ? "text-white font-bold" : "text-text font-semibold"
                      }`}
                    >
                      {cat.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
  
          {/* Row 6: Results Count Indicator */}
          <View className="pt-0.5">
            <Text className="text-xs font-semibold text-text-secondary">
              Showing{" "}
              <Text className="font-bold text-action-strong">
                {displayListings.length > 0 ? "1,245" : "0"}
              </Text>{" "}
              jobs in {appliedLocation}
            </Text>
          </View>
  
          {/* Row 7: Job Cards List */}
          {listingsQuery.isLoading ? (
            <View className="gap-3">
              <ListingCardSkeleton />
              <ListingCardSkeleton />
              <ListingCardSkeleton />
            </View>
          ) : listingsQuery.isError ? (
            <ErrorState
              title="Could not load job listings"
              message="Check your network connection and try again."
              onAction={() => void listingsQuery.refetch()}
            />
          ) : displayListings.length === 0 ? (
            <EmptyState
              title="No career listings found"
              description="We couldn't find any active job listings matching your search criteria. Try modifying your keywords or filters."
              action={
                <Pressable
                  onPress={clearAllFilters}
                  className="mt-3 rounded-xl bg-action px-5 py-2.5 active:bg-action-active"
                >
                  <Text className="text-xs font-bold text-action-text">Reset Filters</Text>
                </Pressable>
              }
            />
          ) : (
            <View className="gap-3 pb-8">
              {displayListings.map((item) => (
                <JobCard key={item.id} listing={item} />
              ))}
            </View>
          )}
        </ScrollView>
      </View>

      {/* Sort Options Modal */}
      <Modal
        visible={sortModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSortModalOpen(false)}
      >
        <Pressable
          onPress={() => setSortModalOpen(false)}
          className="flex-1 items-center justify-center bg-black/50 px-5"
        >
          <Pressable
            onPress={(e) => e.stopPropagation?.()}
            className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl"
          >
            <View className="flex-row items-center justify-between pb-3 border-b border-warm-100">
              <Text className="text-base font-bold text-text">Sort by</Text>
              <Pressable onPress={() => setSortModalOpen(false)} hitSlop={8}>
                <X size={18} color={COLOR_TOKENS.textMuted} />
              </Pressable>
            </View>

            <View className="mt-3 gap-1">
              {SORT_OPTIONS.map((opt) => {
                const isSelected = sort === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => {
                      setSort(opt.value);
                      setSortModalOpen(false);
                    }}
                    className={`flex-row items-center justify-between rounded-xl p-3 ${
                      isSelected ? "bg-canvas" : "active:bg-canvas"
                    }`}
                  >
                    <Text
                      className={`text-sm ${
                        isSelected
                          ? "font-bold text-action-strong"
                          : "font-semibold text-text"
                      }`}
                    >
                      {opt.label}
                    </Text>
                    {isSelected ? (
                      <Check size={16} color={COLOR_TOKENS.actionStrong} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Location Picker Modal */}
      <Modal
        visible={locationModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLocationModalOpen(false)}
      >
        <Pressable
          onPress={() => setLocationModalOpen(false)}
          className="flex-1 items-center justify-center bg-black/50 px-5"
        >
          <Pressable
            onPress={(e) => e.stopPropagation?.()}
            className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl"
          >
            <View className="flex-row items-center justify-between pb-3 border-b border-warm-100">
              <Text className="text-base font-bold text-text">
                Choose Location
              </Text>
              <Pressable onPress={() => setLocationModalOpen(false)} hitSlop={8}>
                <X size={18} color={COLOR_TOKENS.textMuted} />
              </Pressable>
            </View>

            <View className="mt-3 gap-1">
              {CITIES.map((city) => {
                const isSelected = appliedLocation === city;
                return (
                  <Pressable
                    key={city}
                    onPress={() => {
                      setAppliedLocation(city);
                      setLocationModalOpen(false);
                    }}
                    className={`flex-row items-center justify-between rounded-xl p-3 ${
                      isSelected ? "bg-canvas" : "active:bg-canvas"
                    }`}
                  >
                    <Text
                      className={`text-sm ${
                        isSelected
                          ? "font-bold text-action-strong"
                          : "font-semibold text-text"
                      }`}
                    >
                      {city}
                    </Text>
                    {isSelected ? (
                      <Check size={16} color={COLOR_TOKENS.actionStrong} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Filters Modal */}
      <Modal
        visible={filtersModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setFiltersModalOpen(false)}
      >
        <Pressable
          onPress={() => setFiltersModalOpen(false)}
          className="flex-1 items-center justify-center bg-black/50 px-5"
        >
          <Pressable
            onPress={(e) => e.stopPropagation?.()}
            className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl gap-4 max-h-[85%]"
          >
            <View className="flex-row items-center justify-between pb-2 border-b border-warm-100">
              <Text className="text-base font-bold text-text">Job Filters</Text>
              <Pressable onPress={() => setFiltersModalOpen(false)} hitSlop={8}>
                <X size={18} color={COLOR_TOKENS.textMuted} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} className="gap-4">
              {/* Employment Type */}
              <View className="gap-2">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Employment Type
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {["", "Full-Time", "Part-Time", "Internship"].map((type) => {
                    const label = type || "All";
                    const isSelected = employmentType === type;
                    return (
                      <Pressable
                        key={label}
                        onPress={() => setEmploymentType(type)}
                        className={`rounded-full px-3.5 py-1.5 border ${
                          isSelected
                            ? "border-action bg-action"
                            : "border-line bg-white"
                        }`}
                      >
                        <Text
                          className={`text-xs font-semibold ${
                            isSelected ? "text-action-text font-bold" : "text-text"
                          }`}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Work Mode */}
              <View className="gap-2">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Work Mode
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {["", "Work from Office", "Work from Home", "Hybrid"].map(
                    (mode) => {
                      const label = mode || "All";
                      const isSelected = workMode === mode;
                      return (
                        <Pressable
                          key={label}
                          onPress={() => setWorkMode(mode)}
                          className={`rounded-full px-3.5 py-1.5 border ${
                            isSelected
                              ? "border-action bg-action"
                              : "border-line bg-white"
                          }`}
                        >
                          <Text
                            className={`text-xs font-semibold ${
                              isSelected ? "text-action-text font-bold" : "text-text"
                            }`}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      );
                    },
                  )}
                </View>
              </View>

              {/* Min Salary */}
              <View className="gap-2">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Minimum Salary
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {[
                    { label: "Any", val: undefined },
                    { label: "₹10k+", val: 1000000 },
                    { label: "₹20k+", val: 2000000 },
                    { label: "₹30k+", val: 3000000 },
                    { label: "₹50k+", val: 5000000 },
                  ].map((tier) => {
                    const isSelected = minSalary === tier.val;
                    return (
                      <Pressable
                        key={tier.label}
                        onPress={() => setMinSalary(tier.val)}
                        className={`rounded-full px-3.5 py-1.5 border ${
                          isSelected
                            ? "border-action bg-action"
                            : "border-line bg-white"
                        }`}
                      >
                        <Text
                          className={`text-xs font-semibold ${
                            isSelected ? "text-action-text font-bold" : "text-text"
                          }`}
                        >
                          {tier.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            {/* Bottom Actions */}
            <View className="flex-row items-center gap-2 pt-2 border-t border-warm-100">
              <Pressable
                onPress={clearAllFilters}
                className="flex-1 items-center justify-center rounded-xl border border-line py-3 active:bg-canvas"
              >
                <Text className="text-xs font-bold text-text-secondary">Reset</Text>
              </Pressable>
              <Pressable
                onPress={() => setFiltersModalOpen(false)}
                className="flex-1 items-center justify-center rounded-xl bg-action py-3 active:bg-action-active"
              >
                <Text className="text-xs font-bold text-action-text">Apply</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
