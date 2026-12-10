import { Badge, Button, Card } from "./stays-controls";
import { EmptyState, ErrorState, Spinner, Text, cn, useT } from "@vsolve/mobile-ui";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { type StayProperty, type StayReservation, type StayReservationAction } from "../model";
import {
  fetchPartnerStayProperties,
  fetchPartnerStayReservations,
  fetchPartnerStaySummary,
  partnerStayReservationAction,
} from "../queries";
import { PropertyCard } from "./property-card";
import { StayReservationCard } from "./stay-reservation-card";
import { PropertySheet } from "./property-sheet";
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
  const [propertySheetOpen, setPropertySheetOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<StayProperty | null>(null);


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

  const properties = useMemo(() => propertiesQuery.data ?? [], [propertiesQuery.data]);
  const current = properties.filter((p) => p.listing_status !== "ARCHIVED");
  const archived = properties.filter((p) => p.listing_status === "ARCHIVED");

  const propertyCard = (property: StayProperty) => (
    <PropertyCard
      key={property.id}
      property={property}
      onEditDetails={(p) => {
        setEditingProperty(p);
        setPropertySheetOpen(true);
      }}
      onManageRooms={(p) => router.push(`/stays/properties/${p.id}/rooms`)}
      onVisitingHours={(p) => {
        setVisitingHoursProperty(p);
        setVisitingHoursSheetOpen(true);
      }}
      onManagePhotos={(p) => {
        setEditingProperty(p);
        setPropertySheetOpen(true);
      }}
    />
  );

  const allReservations = useMemo(() => reservationsQuery.data ?? [], [reservationsQuery.data]);

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="mx-auto w-full max-w-5xl gap-6 px-4 py-6 pb-24"
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
      >
        {bookings ? (
          <View>
            <Text className="text-xs font-semibold uppercase tracking-[2.16px] text-action">{tr("stays.bookings.eyebrow")}</Text>
            <Text className="mt-1 text-2xl font-extrabold text-navy-900">{tr("stays.bookings.heading")}</Text>
            <Text className="mt-1 text-sm text-text-secondary">{tr("stays.bookings.intro")}</Text>
          </View>
        ) : (
          <View className="flex-row flex-wrap items-center justify-between gap-3">
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="text-2xl font-extrabold text-navy-900">{tr("stays.workspace.heading")}</Text>
              {/* No plans are sold at launch (owner, 8 December 2026): every host is on the free plan. */}
              <Badge tone="success">{tr("stays.plan.free")}</Badge>
            </View>
            <Button onPress={() => { setEditingProperty(null); setPropertySheetOpen(true); }}>{tr("stays.workspace.addProperty")}</Button>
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
            ) : properties.length === 0 ? (
              // The website goes straight to its add-property pages here; the app has none yet.
              <EmptyState
                title="No stay properties listed yet"
                description="Tap 'Add a property' above to list your PG, room, or hostel."
                action={
                  <Button
                    onPress={() => {
                      setEditingProperty(null);
                      setPropertySheetOpen(true);
                    }}
                  >
                    {tr("screens.addAProperty")}
                  </Button>
                }
              />
            ) : current.length === 0 ? (
              <EmptyState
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
          <Card padding="lg">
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
          </Card>
        )}
      </ScrollView>

      {/* Sheets & Dialogs */}
      <PropertySheet
        open={propertySheetOpen}
        onOpenChange={setPropertySheetOpen}
        editingProperty={editingProperty}
      />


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
