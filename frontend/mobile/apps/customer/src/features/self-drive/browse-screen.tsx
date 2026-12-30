// Ported from frontend/apps/customer/features/self-drive/browse-screen.tsx
import { getApiClient } from "@vsolve/mobile-core";
import { Button, COLOR_TOKENS, ErrorState, Skeleton, Text, cn } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  KIND_TABS,
  filterCount,
  isNarrowed,
  resultsTitle,
  timesProblem,
  withKind,
  type VehicleSearch,
} from "@vsolve/query/self-drive";
import { updateSearch, useVehicleResults, useVehicleSearch } from "@vsolve/query/self-drive-api";
import { useSheets } from "@vsolve/query/self-drive-dates";
import { useFocusEffect, useRouter } from "expo-router";
import {
  ArrowLeft,
  ArrowUpDown,
  CalendarX,
  ChevronDown,
  MapPin,
  SlidersHorizontal,
} from "lucide-react-native";
import { useCallback } from "react";
import { BackHandler, FlatList, Platform, Pressable, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Banner } from "@/features/pickup-drop";

import { DatesSheet, QuickDays } from "./dates-sheet";
import { FilterSheet, SortSheet } from "./filter-sheets";
import { LinkButton, Nothing, Panel, Rule, SelfDriveHeader, TimesPeriod } from "./kit";
import { selfDriveHome } from "./navigation";
import { PlaceSheet } from "./place-sheet";
import { VehicleCard } from "./vehicle-card";

/** From this width the cards stand two in a row. */
const TWO_COLUMNS = 700;

type SheetName = "place" | "dates" | "filters" | "sort";

function SearchCard({ search, onSheet }: { search: VehicleSearch; onSheet: (name: SheetName) => void }) {
  return (
    <Panel className="gap-2 px-4 pb-3.5 pt-2 shadow-sm">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={search.place ? `Location, ${search.place.name}` : "Choose location"}
        onPress={() => onSheet("place")}
        className="min-h-touch-lg flex-row items-center gap-2.5 active:opacity-70"
      >
        <MapPin size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
        <Text className={cn("min-w-0 flex-1 text-base font-semibold", search.place ? "text-text" : "text-text-muted")}>
          {search.place?.name ?? "Choose location"}
        </Text>
        <ChevronDown size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
      </Pressable>
      <Rule />
      <TimesPeriod times={search.times} onPress={() => onSheet("dates")} />
      <QuickDays
        round
        days={search.times.days}
        onDays={(days) => (days === null ? onSheet("dates") : updateSearch({ times: { ...search.times, days } }))}
      />
    </Panel>
  );
}

function KindTabs({ search }: { search: VehicleSearch }) {
  return (
    <View accessibilityRole="tablist" className="flex-row gap-0.5 rounded-2xl bg-warm-200 p-1">
      {KIND_TABS.map((tab) => {
        const on = tab.value === search.kind;
        return (
          <Pressable
            key={tab.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => updateSearch(withKind(search, tab.value))}
            className={cn("min-h-touch flex-1 items-center justify-center rounded-xl px-1", on && "bg-navy-700")}
          >
            <Text className={cn("text-sm font-semibold", on ? "text-text-inverse" : "text-text")}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** C10. */
export function SelfDriveBrowseScreen() {
  const router = useRouter();
  // Back returns to the page the customer came in from (the Rides page's Rental tab, or Rentals),
  // by name. Stepping back through history lands on Rides' default page instead: these tabs keep
  // one page mounted, so Rides' own history is gone.
  const toRentalHome = useCallback(() => router.dismissTo(selfDriveHome() as never), [router]);
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === "web") return undefined;
      const back = BackHandler.addEventListener("hardwareBackPress", () => {
        toRentalHome();
        return true;
      });
      return () => back.remove();
    }, [toRentalHome]),
  );
  const insets = useSafeAreaInsets();
  const columns = useWindowDimensions().width >= TWO_COLUMNS ? 2 : 1;
  const search = useVehicleSearch();
  const results = useVehicleResults(getApiClient(), search);
  const sheets = useSheets<SheetName>();

  const vehicles = results.data?.pages.flatMap((page) => page.results) ?? [];
  const count = results.data?.pages[0]?.count;
  const filters = filterCount(search) + (search.text ? 1 : 0);
  // Dates chosen yesterday may have passed: say so instead of showing a failed search.
  const passed = results.isError && timesProblem(search.times) === "passed";
  const changeDates = (
    <Button variant="outline" onPress={() => sheets.show("dates")}>
      Change dates
    </Button>
  );

  const nothing = results.isPending ? (
    <View className="gap-3.5">
      {[0, 1].map((index) => (
        <Skeleton key={index} className="h-72 w-full rounded-[20px]" />
      ))}
    </View>
  ) : passed ? (
    <Nothing icon={CalendarX} title="This time has passed. Choose a later time." action={changeDates} />
  ) : results.isError ? (
    <ErrorState
      title="Could not load vehicles"
      message={friendlyErrorMessage(results.error)}
      actionLabel="Try again"
      onAction={() => void results.refetch()}
    />
  ) : isNarrowed(search) ? (
    <Nothing
      icon={SlidersHorizontal}
      title="No vehicles match these filters."
      action={
        <Button variant="outline" onPress={() => updateSearch({ filters: {}, text: "" })}>
          Clear filters
        </Button>
      }
    />
  ) : (
    <Nothing icon={CalendarX} title="No vehicles for these dates." action={changeDates} />
  );

  return (
    <View className="flex-1 bg-canvas">
      <SelfDriveHeader backTo={selfDriveHome()} onBack={toRentalHome} />
      <FlatList
        key={columns}
        data={vehicles}
        keyExtractor={(vehicle) => vehicle.id}
        numColumns={columns}
        columnWrapperClassName={columns > 1 ? "gap-3.5 px-4" : undefined}
        contentContainerClassName="gap-3.5"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        refreshing={results.isRefetching && !results.isFetchingNextPage}
        onRefresh={() => void results.refetch()}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (results.hasNextPage && !results.isFetchingNextPage) void results.fetchNextPage();
        }}
        renderItem={({ item }) => (
          <View className={columns > 1 ? "flex-1" : "px-4"}>
            <VehicleCard vehicle={item} days={search.times.days} />
          </View>
        )}
        ListHeaderComponent={
          <View>
            <Banner kind="selfDrive" />
            <View className="-mt-8 gap-3.5 px-4">
              <SearchCard search={search} onSheet={sheets.show} />
              <KindTabs search={search} />
              <View className="flex-row items-center justify-between gap-2">
                <Text accessibilityRole="header" accessibilityLiveRegion="polite" className="min-w-0 flex-1 text-base font-bold text-text">
                  {count === undefined ? "" : resultsTitle(count, search.kind, search.place)}
                </Text>
                <LinkButton label="Sort" icon={ArrowUpDown} onPress={() => sheets.show("sort")} />
                <LinkButton
                  label={filters ? `Filters · ${filters}` : "Filters"}
                  icon={SlidersHorizontal}
                  onPress={() => sheets.show("filters")}
                  className="rounded-full border border-line bg-surface px-3"
                />
              </View>
            </View>
          </View>
        }
        ListEmptyComponent={<View className="px-4">{nothing}</View>}
        ListFooterComponent={
          <View className="gap-3 px-4">
            {results.isFetchingNextPage ? <Skeleton className="h-72 w-full rounded-[20px]" /> : null}
            {results.isFetchNextPageError ? (
              <Button variant="outline" block onPress={() => void results.fetchNextPage()}>
                Try again
              </Button>
            ) : null}
            <LinkButton label="Rental home" icon={ArrowLeft} onPress={toRentalHome} />
          </View>
        }
      />
      <PlaceSheet
        key={`place-${sheets.opened}`}
        open={sheets.isOpen("place")}
        place={search.place}
        onClose={sheets.close}
        onChoose={(place) => {
          updateSearch({ place });
          sheets.close();
        }}
      />
      <DatesSheet
        key={`dates-${sheets.opened}`}
        open={sheets.isOpen("dates")}
        times={search.times}
        onClose={sheets.close}
        onConfirm={(times) => {
          updateSearch({ times });
          sheets.close();
        }}
      />
      <FilterSheet
        key={`filters-${sheets.opened}`}
        open={sheets.isOpen("filters")}
        search={search}
        onClose={sheets.close}
        onApply={(change) => {
          updateSearch(change);
          sheets.close();
        }}
      />
      <SortSheet
        open={sheets.isOpen("sort")}
        sort={search.sort}
        hasPlace={search.place !== null}
        onClose={sheets.close}
        onChoose={(sort) => {
          updateSearch({ sort });
          sheets.close();
        }}
      />
    </View>
  );
}
