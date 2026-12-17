import { describeError, usePagedList } from "@vsolve/query/native";
import {
  Spinner,
  ErrorState,
  EmptyState,
  Text,
  cn,
  useT,
  ErrorScrollScope,
  useScrollToError,
} from "@vsolve/mobile-ui";
import {PlanStrip, PlanPanel} from "./plan-panel";
import {PlanPayments} from "./plan-payments";
import {StayBookingsList} from "./stay-bookings-list";
import { Button } from "./stays-controls";

import { useCallback, useMemo, useState, useRef, type ComponentRef } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useRouter, useLocalSearchParams } from "expo-router";

import {
  stayPropertyTypes,
  type StayProperty,
  type StayReservation,
  type StayReservationAction,
  type StayTaxonomyVariant,
} from "../model";
import {
  fetchPartnerStayProperties,
  fetchPartnerStayReservations,
  approveStayReservation,
  fetchPartnerStaySummary,
  fetchStayTaxonomy,
  partnerStayReservationAction,
} from "../queries";
import { PropertyCard } from "./property-card";
import { StayReservationCard } from "./stay-reservation-card";
import { VisitingHoursSheet } from "./visiting-hours-sheet";
import { StaySummaryCards } from "./stay-summary-cards";
import { StayReservationDetailSheet } from "./stay-reservation-detail-sheet";
const friendlyErrorMessage = (error: unknown) => describeError(error, "mutation").message;

export function PartnerStaysScreen({
  initialTab = "properties",
}: {
  initialTab?: "properties" | "bookings";
}) {
  const tr = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Enquiries and visits have their own pages; this one is the dashboard, or the bookings list.
  const params=useLocalSearchParams<{tab?:string}>();
  const tab=params.tab==="plan"||params.tab==="payments"?params.tab:"properties";
  const [history,setHistory]=useState<"current"|"past">("current");
  const bookings = initialTab === "bookings";

  // Property sub-filters & sheets
  const [showArchived, setShowArchived] = useState(false);

  // Visiting Hours Sheet
  const [visitingHoursSheetOpen, setVisitingHoursSheetOpen] = useState(false);
  const [visitingHoursProperty, setVisitingHoursProperty] = useState<StayProperty | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);

  // Reservations Detail Sheet
  const [selectedReservation, setSelectedReservation] = useState<StayReservation | null>(null);

  // Queries. The summary shares its key with the cards, so pull-to-refresh reloads what they show.
  const summaryQuery = useQuery({
    queryKey: ["partner-stays", "summary"],
    queryFn: fetchPartnerStaySummary,
    enabled: !bookings,
  });

  const propertiesQuery = useQuery({
    queryKey: ["partner-stay-properties"],
    queryFn: fetchPartnerStayProperties,
    enabled: !bookings,
  });

  // Each type's questions and facilities, for "Edit details". Same key as the add-property pages.
  const taxonomyQuery = useQuery({
    queryKey: ["partner-stays", "taxonomy"],
    queryFn: fetchStayTaxonomy,
    enabled: !bookings,
  });
  const variantById = useMemo(() => {
    const map = new Map<string, StayTaxonomyVariant>();
    for (const type of stayPropertyTypes(taxonomyQuery.data ?? [])) map.set(type.variant.id, type.variant);
    return map;
  }, [taxonomyQuery.data]);

  // Keep the first-listing shortcut for bare /stays, but never swallow an explicit dashboard tab.
  const firstListing = !bookings && !params.tab && propertiesQuery.isSuccess && propertiesQuery.data.length === 0;
  useFocusEffect(
    useCallback(() => {
      if (firstListing) router.replace("/stays/new");
    }, [firstListing, router]),
  );

  const reservationsQuery = usePagedList(
    ["partner-stays", "reservations"], fetchPartnerStayReservations, { enabled: bookings },
  );
  const reservationMutation = useMutation({
    mutationFn: ({ id, action, reason, depositReturnPaise, depositReason }: {
      id: string;
      action: StayReservationAction | "accept" | "decline";
      reason?: string;
      depositReturnPaise?: number;
      depositReason?: string;
    }) => action === "accept" || action === "decline"
      ? approveStayReservation(id, action)
      : partnerStayReservationAction(id, action, reason, depositReturnPaise, depositReason),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      setSelectedReservation(null);
      void queryClient.invalidateQueries({ queryKey: ["partner-stay-properties"] });
      void queryClient.invalidateQueries({ queryKey: ["partner-stays"] });
    },
    onError: (err: Error) => setActionError(friendlyErrorMessage(err)),
  });

  const isRefreshing = bookings
    ? reservationsQuery.isLoading
    : propertiesQuery.isRefetching || summaryQuery.isRefetching;

  const onRefresh = () => {
    void queryClient.invalidateQueries({queryKey:["partner-stays"]});
    if (bookings) return;
    void propertiesQuery.refetch();
    void summaryQuery.refetch();
  };

  // A card's "Edit details" form reaches this through `useShowFirstError`.
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const errorScroll = useScrollToError(scrollRef);
  const properties = useMemo(() => propertiesQuery.data ?? [], [propertiesQuery.data]);
  const current = properties.filter((p) => p.listing_status !== "ARCHIVED");
  const archived = properties.filter((p) => p.listing_status === "ARCHIVED");

  const propertyCard = (property: StayProperty) => (
    <ErrorScrollScope key={property.id} scroll={errorScroll}>
      <PropertyCard
        property={property}
        variant={variantById.get(variantIdOf(property))}
        onManageRooms={(p) => router.push(`/stays/properties/${p.id}/rooms`)}
        onVisitingHours={(p) => {
          setVisitingHoursProperty(p);
          setVisitingHoursSheetOpen(true);
        }}
      />
    </ErrorScrollScope>
  );

  const allReservations = reservationsQuery.items;

  if (firstListing) return null;

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="mx-auto w-full max-w-5xl gap-6 px-4 py-6"
        // "Edit details" opens inside a card: a tap on Save with the keyboard up still saves.
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
      >
        {bookings ? (
          <View>
            <Text className="text-xs font-semibold uppercase tracking-[0.18em] text-action">{tr("stays.bookings.eyebrow")}</Text>
            <Text accessibilityRole="header" className="mt-1 text-2xl font-extrabold text-navy-900">{tr("stays.bookings.heading")}</Text>
            <Text className="mt-1 text-sm text-text-secondary">{tr("stays.bookings.intro")}</Text>
          </View>
        ) : (
          <View className="flex-row flex-wrap items-center justify-between gap-3">
            <View className="min-w-0 max-w-full items-start gap-1">
              <Text accessibilityRole="header" className="text-2xl font-extrabold text-navy-900">{tr("stays.workspace.heading")}</Text>

            </View>
            <Button onPress={() => router.push("/stays/new")}>{tr("stays.workspace.addProperty")}</Button>
          </View>
        )}
        {taxonomyQuery.error ? <Text className="text-sm text-danger-text">{friendlyErrorMessage(taxonomyQuery.error)}</Text> : null}
        <View accessibilityRole="tablist" accessibilityLabel={tr("stays.sections.ariaLabel")} className="flex-row flex-wrap gap-1 rounded-[10px] bg-surface-sunken p-1 lg:hidden">
          {(["properties", "enquiries", "visits","bookings"] as const).map((item) => {
            const selected = bookings ? item==="bookings" : item==="properties";
            return (
              <Pressable
                key={item}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => {
                  if (!selected) router.push(item === "properties" ? "/stays" : `/stays/${item}`);
                  else if (item === "properties") router.setParams({ tab: "properties" });
                }}
                className={cn("min-h-11 grow items-center justify-center rounded-control px-1", selected && "bg-surface shadow-sm")}
              >
                <Text className={cn("text-sm font-bold tracking-tight", selected ? "text-text" : "text-text-secondary")}>{tr(item==="bookings"?"stays.bookings.heading":`stays.sections.${item}`)}</Text>
              </Pressable>
            );
          })}
        </View>

        {actionError ? (
          <View className="mb-3 rounded-lg bg-rose-50 p-3">
            <Text className="text-xs text-rose-600 font-medium">{actionError}</Text>
          </View>
        ) : null}

        {!bookings && propertiesQuery.isSuccess && <View className="gap-6">
          <View accessibilityRole="tablist" accessibilityLabel={tr("stays.workspace.tabsLabel")} className="flex-row flex-wrap gap-1 border-b border-line">
            {(["properties","plan","payments"] as const).map((key,i)=><Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:tab===key}} aria-selected={tab===key} onPress={()=>router.setParams({tab:key})} className={cn("-mb-px min-h-11 min-w-0 grow items-center justify-center border-b-2 px-1",tab===key?"border-action":"border-transparent")}><Text className={cn("text-center text-sm font-semibold",tab===key?"text-navy-900":"text-text-secondary")}>{tr(["stays.workspace.tabProperties","stays.workspace.tabPlan","stays.workspace.tabPayments"][i]!)}</Text></Pressable>)}
          </View>
          {tab==="plan"?<PlanPanel properties={current}/>:tab==="payments"?<PlanPayments/>:null}
        </View>}
        {!bookings && (tab==="properties" || !propertiesQuery.isSuccess) && (
          <View className="flex-col gap-6">
            {properties.length > 0 ? <><StaySummaryCards /><PlanStrip /></> : null}

            {propertiesQuery.isLoading ? (
              <Text className="text-sm text-text-secondary">{tr("common.loading")}</Text>
            ) : propertiesQuery.isError ? (
              <Text className="text-sm text-danger-text">{friendlyErrorMessage(propertiesQuery.error)}</Text>
            ) : properties.length === 0 ? (
              <EmptyState compact title={tr("stays.workspace.emptyTitle")} description={tr("stays.workspace.emptyBody")} />
            ) : current.length === 0 ? (
              <EmptyState
                compact
                title={tr("stays.workspace.noActiveTitle")}
                description={tr("stays.workspace.noActiveDescription")}
              />
            ) : (
              <View className="gap-4">{current.map(propertyCard)}</View>
            )}

            {archived.length > 0 ? (
              <View className="gap-3">
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showArchived }}
                  onPress={() => setShowArchived((open) => !open)}
                  className="self-start"
                >
                  <Text className="text-sm font-semibold text-text-link">
                    {tr(showArchived ? "stays.workspace.hideArchived" : "stays.workspace.showArchived", { n: archived.length })}
                  </Text>
                </Pressable>
                {showArchived ? <View className="gap-4">{archived.map(propertyCard)}</View> : null}
              </View>
            ) : null}
          </View>
        )}

        {bookings && <View className="gap-6">
          <View accessibilityRole="tablist" className="flex-row flex-wrap gap-2">
            {(["current","past"] as const).map(key=><Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:history===key}} onPress={()=>setHistory(key)} className={history===key?"min-h-10 justify-center rounded-full bg-navy-900 px-4":"min-h-10 justify-center rounded-full border border-line bg-surface px-4"}><Text className={history===key?"text-sm font-semibold text-white":"text-sm font-semibold text-text"}>{tr(key==="current"?"stays.bookings.tabCurrent":"stays.bookings.tabPast")}</Text></Pressable>)}
          </View><StayBookingsList key={history} tab={history}/></View>}
        {bookings && (allReservations.length>0 || Boolean(reservationsQuery.error)) && (
          <View>
          <Text className="mb-3 text-base font-bold text-navy-900">{tr("stays.bookings.paidHeading")}</Text>
            {reservationsQuery.isLoading ? (
              <View className="items-center py-12">
                <Spinner />
              </View>
            ) : reservationsQuery.error ? (
              <ErrorState
                title={tr("screens.couldNotLoadReservations")}
                message={reservationsQuery.error?.message ?? "An error occurred"}
                onAction={() => void reservationsQuery.refetch()}
                actionLabel={tr("common.retry")}
              />
            ) : allReservations.length === 0 ? (
              <EmptyState
                compact
                title={tr("stays.bookings.emptyTitle")}
                description={tr("stays.bookings.emptyDescription")}
              />
            ) : (
              <View className="flex-col gap-3">
                {allReservations.map((reservation) => (
                  <StayReservationCard
                    key={reservation.id}
                    reservation={reservation}
                    onSelect={row => { setActionError(null); setSelectedReservation(row); }}
                    deciding={reservationMutation.isPending}
                    onDecision={action => reservationMutation.mutate({ id: reservation.id, action })}
                  />
                ))}
                {reservationsQuery.hasMore && (
                  <Button loading={reservationsQuery.loadingMore} onPress={reservationsQuery.loadMore}>{tr("ui.loadMore.label")}</Button>
                )}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Sheets & Dialogs */}
      <VisitingHoursSheet
        open={visitingHoursSheetOpen}
        onOpenChange={setVisitingHoursSheetOpen}
        property={visitingHoursProperty}
      />

      <StayReservationDetailSheet
        key={selectedReservation?.id ?? "closed"}
        open={selectedReservation !== null}
        reservation={selectedReservation}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedReservation(null);
            reservationMutation.reset();
          }
        }}
        onCheckIn={(id) => reservationMutation.mutate({ id, action: "check_in" })}
        onCheckOut={(id, depositReturnPaise, depositReason) => reservationMutation.mutate({ id, action: "check_out", depositReturnPaise, depositReason })}
        onNoShow={(id) => reservationMutation.mutate({ id, action: "no_show" })}
        onCancel={(id, reason) => reservationMutation.mutate({ id, action: "cancel", reason })}
        isPending={reservationMutation.isPending}
        actionError={actionError}
      />
    </View>
  );
}

/** The API sends the property type's id; the app's own type calls it a variant object. */
function variantIdOf(property: StayProperty): string {
  const variant: unknown = property.variant;
  if (typeof variant === "string") return variant;
  return variant && typeof variant === "object" && "id" in variant && typeof variant.id === "string" ? variant.id : "";
}
