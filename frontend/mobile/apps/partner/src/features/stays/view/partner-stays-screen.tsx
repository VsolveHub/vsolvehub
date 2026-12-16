import { Badge, Button } from "./stays-controls";
import {
  EmptyState,
  ErrorState,
  Spinner,
  Text,
  cn,
  useT,
  ErrorScrollScope,
  useScrollToError,
} from "@vsolve/mobile-ui";
import { useCallback, useMemo, useState, useRef, type ComponentRef } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";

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
  fetchPartnerStaySummary,
  fetchStayTaxonomy,
  partnerStayReservationAction,
} from "../queries";
import { PropertyCard } from "./property-card";
import { StayReservationCard } from "./stay-reservation-card";
import { VisitingHoursSheet } from "./visiting-hours-sheet";
import { StaySummaryCards } from "./stay-summary-cards";
import { StayReservationDetailSheet } from "./stay-reservation-detail-sheet";

export function PartnerStaysScreen({
  initialTab = "properties",
}: {
  initialTab?: "properties" | "bookings";
}) {
  const tr = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Enquiries and visits have their own pages; this one is the dashboard, or the bookings list.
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

  // As on the website, a host with nothing listed yet goes straight to adding a property.
  const firstListing = !bookings && propertiesQuery.isSuccess && propertiesQuery.data.length === 0;
  useFocusEffect(
    useCallback(() => {
      if (firstListing) router.replace("/stays/new");
    }, [firstListing, router]),
  );

  const reservationsQuery = useQuery({
    queryKey: ["partner-stay-reservations"],
    queryFn: fetchPartnerStayReservations,
    enabled: bookings,
  });

  const reservationMutation = useMutation({
    mutationFn: ({
      id,
      action,
      reason,
    }: {
      id: string;
      action: StayReservationAction;
      reason?: string;
    }) => partnerStayReservationAction(id, action, reason),
    onSuccess: () => {
      setActionError(null);
      setSelectedReservation(null);
      void queryClient.invalidateQueries({ queryKey: ["partner-stay-reservations"] });
      void queryClient.invalidateQueries({ queryKey: ["partner-stay-properties"] });
      void queryClient.invalidateQueries({ queryKey: ["partner-stays"] });
    },
    onError: (err: Error) => setActionError(err.message),
  });

  const isRefreshing = bookings
    ? reservationsQuery.isRefetching
    : propertiesQuery.isRefetching || summaryQuery.isRefetching;

  const onRefresh = () => {
    if (bookings) {
      void reservationsQuery.refetch();
      return;
    }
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

  const allReservations = useMemo(() => reservationsQuery.data ?? [], [reservationsQuery.data]);

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="mx-auto w-full max-w-5xl gap-4 px-4 py-4 pb-24"
        // "Edit details" opens inside a card: a tap on Save with the keyboard up still saves.
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
      >
        {bookings ? (
          <View>
            <Text accessibilityRole="header" className="text-xl font-extrabold text-navy-900">{tr("stays.bookings.heading")}</Text>
            <Text className="mt-1 text-sm text-text-secondary">{tr("stays.bookings.intro")}</Text>
          </View>
        ) : (
          <View className="flex-row items-center justify-between gap-3">
            <View className="min-w-0 flex-1 items-start gap-1">
              <Text accessibilityRole="header" className="text-xl font-extrabold text-navy-900">{tr("stays.workspace.heading")}</Text>
              {/* No plans are sold at launch (owner, 8 December 2026): every host is on the free plan. */}
              <Badge tone="success">{tr("stays.plan.free")}</Badge>
            </View>
            <Button size="sm" onPress={() => router.push("/stays/new")}>{tr("stays.workspace.addProperty")}</Button>
          </View>
        )}
        <View accessibilityRole="tablist" accessibilityLabel={tr("stays.sections.ariaLabel")} className="flex-row gap-1 rounded-control bg-surface-sunken p-1 lg:hidden">
          {(["properties", "enquiries", "visits"] as const).map((item) => {
            const selected = !bookings && item === "properties";
            return (
              <Pressable
                key={item}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => {
                  if (!selected) router.push(item === "properties" ? "/stays" : `/stays/${item}`);
                }}
                className={cn("min-h-10 flex-1 items-center justify-center rounded-control px-3", selected && "bg-surface shadow-sm")}
              >
                <Text className={cn("text-sm font-bold tracking-tight", selected ? "text-text" : "text-text-secondary")}>{tr(`stays.sections.${item}`)}</Text>
              </Pressable>
            );
          })}
        </View>

        {actionError ? (
          <View className="mb-3 rounded-lg bg-rose-50 p-3">
            <Text className="text-xs text-rose-600 font-medium">{actionError}</Text>
          </View>
        ) : null}

        {!bookings && (
          <View className="flex-col gap-4">
            {properties.length > 0 ? <StaySummaryCards /> : null}

            {propertiesQuery.isLoading ? (
              <View className="py-12 items-center">
                <Spinner size="lg" />
              </View>
            ) : propertiesQuery.isError ? (
              <ErrorState
                title={tr("screens.couldNotLoadProperties")}
                message={propertiesQuery.error?.message ?? "An error occurred"}
                onAction={() => void propertiesQuery.refetch()}
                actionLabel={tr("common.retry")}
              />
            ) : firstListing ? (
              <View />
            ) : current.length === 0 ? (
              <EmptyState
                title={tr("stays.workspace.noActiveTitle")}
                description={tr("stays.workspace.noActiveDescription")}
              />
            ) : (
              <View className="gap-3">{current.map(propertyCard)}</View>
            )}

            {archived.length > 0 ? (
              <View className="gap-3">
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showArchived }}
                  onPress={() => setShowArchived((open) => !open)}
                  className="self-start py-1"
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

        {bookings && (
          <View>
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
                    onSelect={setSelectedReservation}
                  />
                ))}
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
        open={selectedReservation !== null}
        reservation={selectedReservation}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedReservation(null);
            reservationMutation.reset();
          }
        }}
        onCheckIn={(id) => reservationMutation.mutate({ id, action: "check_in" })}
        onCheckOut={(id) => reservationMutation.mutate({ id, action: "check_out" })}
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
