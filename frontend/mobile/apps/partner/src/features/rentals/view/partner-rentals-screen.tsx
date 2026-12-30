import { getApiClient } from "@vsolve/mobile-core";
import { Button, COLOR_TOKENS, EmptyState, ErrorState, Spinner, Text, cn, useT } from "@vsolve/mobile-ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { partnerBookingPath } from "@vsolve/query/partner-vehicle-booking";
import { VEHICLES_PATH } from "@vsolve/query/vehicle-listing";
import { useSelfDriveOpen } from "@vsolve/query/vehicle-listing-api";
import { Plus } from "lucide-react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, View } from "react-native";

import {
  type PartnerBookingActionRequest,
  type PartnerRentalAsset,
  type PartnerRentalBooking,
} from "../model";
import {
  deletePartnerRentalAsset,
  fetchPartnerRentalAssets,
  fetchPartnerRentalBookings,
  partnerRentalAssetAction,
  partnerRentalBookingAction,
} from "../queries";
import {
  DisputeDialog,
  HandoverPinDialog,
  PartnerCancelDialog,
  ReturnChoiceDialog,
} from "./rental-action-dialogs";
import { RentalAdCard } from "./rental-ad-card";
import { RentalAdSheet } from "./rental-ad-sheet";
import { RentalBookingCard } from "./rental-booking-card";
import { RentalBookingDetailSheet } from "./rental-booking-detail-sheet";

const BOOKING_STATUS_FILTERS = [
  "ALL",
  "PENDING_PAYMENT",
  "CONFIRMED",
  "HANDOVER",
  "RETURNED",
  "CANCELLED",
  "DISPUTED",
] as const;

type BookingFilter = (typeof BOOKING_STATUS_FILTERS)[number];

export function PartnerRentalsScreen({ initialTab = "ads" }: { initialTab?: "ads" | "bookings" }) {
  const t = useT();
  const queryClient = useQueryClient();
  const localParams = useLocalSearchParams<{ add?: string; status?: string }>();
  const [tab, setTab] = useState<"ads" | "bookings">(initialTab);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  if (prevInitialTab !== initialTab) {
    setPrevInitialTab(initialTab);
    setTab(initialTab);
  }
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<PartnerRentalAsset | null>(null);

  const initialStatusFilter =
    localParams.status &&
    BOOKING_STATUS_FILTERS.includes(localParams.status.toUpperCase() as BookingFilter)
      ? (localParams.status.toUpperCase() as BookingFilter)
      : "ALL";

  // Status filter for bookings (Web W-032 / W-090)
  const [bookingStatusFilter, setBookingStatusFilter] = useState<BookingFilter>(initialStatusFilter);

  const router = useRouter();
  const vehiclesOpen = useSelfDriveOpen(getApiClient());

  const handleTabChange = (nextTab: "ads" | "bookings") => {
    setTab(nextTab);
    if (nextTab === "bookings") {
      router.replace("/rentals/bookings" as never);
    } else {
      router.replace("/rentals" as never);
    }
  };

  const handleSelectStatusFilter = (st: BookingFilter) => {
    setBookingStatusFilter(st);
    router.setParams({ status: st === "ALL" ? "" : st.toLowerCase() });
  };

  const [prevAddParam, setPrevAddParam] = useState(localParams.add);
  if (localParams.add !== prevAddParam) {
    setPrevAddParam(localParams.add);
    if (localParams.add === "1" || localParams.add === "true") {
      setTab("ads");
      setEditingAsset(null);
      setSheetOpen(true);
    }
  }

  const [prevStatusParam, setPrevStatusParam] = useState(localParams.status);
  if (localParams.status !== prevStatusParam) {
    setPrevStatusParam(localParams.status);
    if (
      localParams.status &&
      BOOKING_STATUS_FILTERS.includes(localParams.status.toUpperCase() as BookingFilter)
    ) {
      setBookingStatusFilter(localParams.status.toUpperCase() as BookingFilter);
    }
  }

  // Dialog states
  const [handoverBooking, setHandoverBooking] = useState<PartnerRentalBooking | null>(null);
  const [returnChoiceBooking, setReturnChoiceBooking] = useState<PartnerRentalBooking | null>(null);
  const [disputeBooking, setDisputeBooking] = useState<PartnerRentalBooking | null>(null);
  const [cancelBooking, setCancelBooking] = useState<PartnerRentalBooking | null>(null);
  const [detailBooking, setDetailBooking] = useState<PartnerRentalBooking | null>(null);
  // A vehicle has its own page, with a handover this sheet does not have.
  const openBooking = (booking: PartnerRentalBooking) =>
    booking.vehicle ? router.push(partnerBookingPath(booking.id) as never) : setDetailBooking(booking);
  const [serverHandoverError, setServerHandoverError] = useState<string | null>(null);

  const assetsQuery = useQuery({
    queryKey: ["partner-rental-assets"],
    queryFn: fetchPartnerRentalAssets,
  });

  const bookingsQuery = useQuery({
    queryKey: ["partner-rental-bookings", bookingStatusFilter],
    queryFn: () => fetchPartnerRentalBookings(bookingStatusFilter === "ALL" ? undefined : bookingStatusFilter),
  });

  // Defensive client-side filtering matching web (W-090)
  const filteredBookings = useMemo(() => {
    const rows = bookingsQuery.data ?? [];
    if (bookingStatusFilter === "ALL") return rows;
    return rows.filter((b) => (b.status ?? "").toUpperCase() === bookingStatusFilter);
  }, [bookingsQuery.data, bookingStatusFilter]);

  const deleteAssetMutation = useMutation({
    mutationFn: (assetId: string) => deletePartnerRentalAsset(assetId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner-rental-assets"] });
      Alert.alert(t("screens.deleted"), t("screens.rentalEquipmentListingWasRemoved"));
    },
    onError: (err: Error) => {
      Alert.alert(t("screens.error"), err?.message || "Could not delete equipment listing.");
    },
  });

  const handleDeleteAsset = (asset: PartnerRentalAsset) => {
    Alert.alert(
      t("screens.deleteListing"),
      `Are you sure you want to delete "${asset.title}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => deleteAssetMutation.mutate(asset.id),
        },
      ],
    );
  };

  const assetActionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "submit" | "pause" | "resume" }) =>
      partnerRentalAssetAction(id, action),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner-rental-assets"] });
      Alert.alert(t("screens.success"), t("screens.equipmentAdUpdatedSuccessfully"));
    },
    onError: (err: Error) => {
      Alert.alert(t("screens.actionFailed"), err?.message || "Could not update status.");
    },
  });

  const bookingActionMutation = useMutation({
    mutationFn: ({
      bookingId,
      action,
      payload,
    }: {
      bookingId: string;
      action: "handover" | "return" | "release-deposit" | "dispute-deposit" | "cancel";
      payload?: PartnerBookingActionRequest;
    }) => partnerRentalBookingAction(bookingId, action, payload),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["partner-rental-bookings"] });
      setHandoverBooking(null);
      setDisputeBooking(null);
      setCancelBooking(null);
      setServerHandoverError(null);

      // On return success, show post-return deposit decision choice (GAP-R-12 / W-035)
      if (vars.action === "return") {
        const found = bookingsQuery.data?.find((b) => b.id === vars.bookingId);
        if (found) {
          setReturnChoiceBooking(found);
        }
      } else {
        Alert.alert(t("screens.success"), t("screens.bookingStatusUpdatedSuccessfully"));
      }
    },
    onError: (err: Error, vars) => {
      if (vars.action === "handover") {
        setServerHandoverError(err?.message || "Invalid handover PIN. Please check with customer.");
      } else {
        Alert.alert(t("screens.actionFailed"), err?.message || "Could not complete booking action.");
      }
    },
  });

  const handleToggleStatus = (asset: PartnerRentalAsset) => {
    const nextAction = asset.status === "PAUSED" ? "resume" : "pause";
    assetActionMutation.mutate({ id: asset.id, action: nextAction });
  };

  const handleSubmitForReview = (asset: PartnerRentalAsset) => {
    assetActionMutation.mutate({ id: asset.id, action: "submit" });
  };

  // Handover action (GAP-R-01)
  const handleStartHandover = (booking: PartnerRentalBooking) => {
    setServerHandoverError(null);
    setHandoverBooking(booking);
  };

  const handleConfirmHandoverPin = (pin: string) => {
    if (!handoverBooking) return;
    bookingActionMutation.mutate({
      bookingId: handoverBooking.id,
      action: "handover",
      payload: { pin, consume_paise: 0 },
    });
  };

  // Return action
  const handleReturn = (booking: PartnerRentalBooking) => {
    Alert.alert(
      t("screens.confirmEquipmentReturn"),
      `Has ${booking.asset?.title || "the equipment"} been returned safely?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Confirm Return",
          onPress: () =>
            bookingActionMutation.mutate({
              bookingId: booking.id,
              action: "return",
              payload: { consume_paise: 0 },
            }),
        },
      ],
    );
  };

  // Release full deposit
  const handleReleaseDeposit = (booking: PartnerRentalBooking) => {
    bookingActionMutation.mutate({
      bookingId: booking.id,
      action: "release-deposit",
      payload: { consume_paise: 0 },
    });
  };

  // Dispute deposit claim (GAP-R-06)
  const handleOpenDispute = (booking: PartnerRentalBooking) => {
    setDisputeBooking(booking);
  };

  const handleSubmitDispute = (reason: string, consumePaise: number, photoIds: string[]) => {
    if (!disputeBooking) return;
    bookingActionMutation.mutate({
      bookingId: disputeBooking.id,
      action: "dispute-deposit",
      payload: {
        reason,
        consume_paise: consumePaise,
        photo_ids: photoIds,
      },
    });
  };

  // Pre-handover cancel (GAP-R-13)
  const handleOpenCancel = (booking: PartnerRentalBooking) => {
    setCancelBooking(booking);
  };

  const handleSubmitCancel = (reason: string) => {
    if (!cancelBooking) return;
    bookingActionMutation.mutate({
      bookingId: cancelBooking.id,
      action: "cancel",
      payload: { reason, consume_paise: 0 },
    });
  };

  const isRefreshing = assetsQuery.isRefetching || bookingsQuery.isRefetching;
  const onRefresh = () => {
    void assetsQuery.refetch();
    void bookingsQuery.refetch();
  };

  return (
    <View className="flex-1 bg-canvas">
      {/* Header bar */}
      <View className="border-b border-line bg-surface px-4 pb-3 pt-4">
        <View className="flex-row items-center justify-between">
          <View className="min-w-0 flex-1 pr-3">
            <Text className="text-xl font-extrabold text-navy-900">{t("screens.rentalWorkspace")}</Text>
            <Text className="text-xs text-text-muted">
              {t("screens.manageEquipmentInventoryAndCustomerRentals")}
            </Text>
          </View>
          <Button
            variant="primary"
            size="sm"
            onPress={() => {
              setEditingAsset(null);
              setSheetOpen(true);
            }}
            className="shrink-0"
            icon={<Plus size={15} color={COLOR_TOKENS.textInverse} />}
          >
            {t("screens.postAd")}
          </Button>
        </View>

        {/* Tab switch */}
        <View
          accessibilityRole="tablist"
          accessibilityLabel={t("screens.rentalsSections")}
          className="mt-4 flex-row rounded-xl bg-surface-muted p-1"
        >
          {/* Self-drive cars, bikes and scooters, only once they are open to this partner. */}
          {vehiclesOpen ? (
            <Button
              variant="ghost"
              accessibilityRole="tab"
              accessibilityState={{ selected: false }}
              onPress={() => router.replace(VEHICLES_PATH as never)}
              className="flex-1 rounded-lg bg-transparent py-2"
            >
              <Text className="text-xs font-bold text-text-muted">{t("vehicles.section")}</Text>
            </Button>
          ) : null}
          <Button
            variant="ghost"
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === "ads" }}
            onPress={() => handleTabChange("ads")}
            className={cn(
              "flex-1 rounded-lg py-2",
              tab === "ads" ? "bg-surface shadow-xs" : "bg-transparent",
            )}
          >
            <Text
              className={cn(
                "text-xs font-bold",
                tab === "ads" ? "text-navy-900" : "text-text-muted",
              )}
            >
              {t("screens.myAds")}{assetsQuery.data?.length ?? 0})
            </Text>
          </Button>
          <Button
            variant="ghost"
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === "bookings" }}
            onPress={() => handleTabChange("bookings")}
            className={cn(
              "flex-1 rounded-lg py-2",
              tab === "bookings" ? "bg-surface shadow-xs" : "bg-transparent",
            )}
          >
            <Text
              className={cn(
                "text-xs font-bold",
                tab === "bookings" ? "text-navy-900" : "text-text-muted",
              )}
            >
              {t("screens.bookings")}{bookingsQuery.data?.length ?? 0})
            </Text>
          </Button>
        </View>

        {/* Status filter pills for Bookings view (Web W-032) */}
        {tab === "bookings" ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="mt-3"
            contentContainerClassName="gap-1.5 py-1"
          >
            {BOOKING_STATUS_FILTERS.map((st) => (
              <Pressable
                key={st}
                onPress={() => handleSelectStatusFilter(st)}
                className={`rounded-full px-3 py-1 border ${
                  bookingStatusFilter === st
                    ? "border-navy-900 bg-navy-900"
                    : "border-line bg-surface"
                }`}
              >
                <Text
                  className={`text-xs font-bold ${
                    bookingStatusFilter === st ? "text-white" : "text-text-secondary"
                  }`}
                >
                  {t(`rentals.bookingStatus.${st.toLowerCase().replace(/_(\w)/g, (_, c: string) => c.toUpperCase())}`)}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>

      <ScrollView
        className="flex-1"
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
        contentContainerClassName="flex-grow px-4 pb-16 pt-4"
      >
        {tab === "ads" ? (
          assetsQuery.isPending ? (
            <View className="items-center py-12">
              <Spinner size="lg" />
              <Text className="mt-2 text-xs text-text-muted">{t("screens.loadingRentalAds")}</Text>
            </View>
          ) : assetsQuery.isError ? (
            <ErrorState
              title={t("screens.failedToLoadRentalAds")}
              message={t("screens.checkYourNetworkConnectionAndTry")}
              actionLabel={t("common.retry")}
              onAction={() => void assetsQuery.refetch()}
            />
          ) : (assetsQuery.data?.length ?? 0) === 0 ? (
            <EmptyState
              title={t("screens.noRentalEquipmentListed")}
              description={t("screens.postYourToolsCamerasMachineryOr")}
              action={
                <Button
                  variant="primary"
                  onPress={() => {
                    setEditingAsset(null);
                    setSheetOpen(true);
                  }}
                >
                  <Text className="font-bold text-white">{t("screens.postFirstEquipmentAd")}</Text>
                </Button>
              }
            />
          ) : (
            <View className="flex-col gap-3">
              {assetsQuery.data?.map((asset) => (
                <RentalAdCard
                  key={asset.id}
                  asset={asset}
                  onEdit={(item) => {
                    setEditingAsset(item);
                    setSheetOpen(true);
                  }}
                  onToggleStatus={handleToggleStatus}
                  onSubmitForReview={handleSubmitForReview}
                  onDelete={handleDeleteAsset}
                  isSubmitting={assetActionMutation.isPending || deleteAssetMutation.isPending}
                />
              ))}
            </View>
          )
        ) : bookingsQuery.isPending ? (
          <View className="items-center py-12">
            <Spinner size="lg" />
            <Text className="mt-2 text-xs text-text-muted">{t("screens.loadingCustomerBookings")}</Text>
          </View>
        ) : bookingsQuery.isError ? (
          <ErrorState
            title={t("screens.failedToLoadBookings")}
            message={t("screens.checkYourNetworkConnectionAndTry")}
            actionLabel={t("common.retry")}
            onAction={() => void bookingsQuery.refetch()}
          />
        ) : filteredBookings.length === 0 ? (
          <EmptyState
            title={
              bookingStatusFilter === "ALL"
                ? "No bookings yet"
                : `No ${bookingStatusFilter.replace(/_/g, " ").toLowerCase()} bookings`
            }
            description={
              bookingStatusFilter === "ALL"
                ? "When customers book your rental equipment, active orders and handover schedules will appear here."
                : "Try another status filter to see more."
            }
          />
        ) : (
          <View className="flex-col gap-3">
            {filteredBookings.map((booking) => (
              <RentalBookingCard
                key={booking.id}
                booking={booking}
                onHandover={handleStartHandover}
                onReturn={handleReturn}
                onReleaseDeposit={handleReleaseDeposit}
                onDisputeDeposit={handleOpenDispute}
                onCancelBooking={handleOpenCancel}
                onViewDetails={openBooking}
              />
            ))}
          </View>
        )}
      </ScrollView>

      {/* Ad Post/Edit Sheet */}
      <RentalAdSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        editingAsset={editingAsset}
      />

      {/* Handover PIN Modal (GAP-R-01) */}
      <HandoverPinDialog
        open={Boolean(handoverBooking)}
        onOpenChange={(v) => {
          if (!v) setHandoverBooking(null);
        }}
        equipmentTitle={handoverBooking?.asset?.title || "Equipment"}
        customerName={handoverBooking?.customer_name || "Customer"}
        onSubmit={handleConfirmHandoverPin}
        isPending={bookingActionMutation.isPending}
        serverError={serverHandoverError}
      />

      {/* Post-Return Choice Dialog (GAP-R-12 / W-035) */}
      <ReturnChoiceDialog
        open={Boolean(returnChoiceBooking)}
        onOpenChange={(v) => {
          if (!v) setReturnChoiceBooking(null);
        }}
        equipmentTitle={returnChoiceBooking?.asset?.title || "Equipment"}
        onReleaseFull={() => {
          if (returnChoiceBooking) handleReleaseDeposit(returnChoiceBooking);
          setReturnChoiceBooking(null);
        }}
        onOpenDispute={() => {
          if (returnChoiceBooking) setDisputeBooking(returnChoiceBooking);
          setReturnChoiceBooking(null);
        }}
      />

      {/* Dispute Claim Dialog (GAP-R-06 / W-036) */}
      <DisputeDialog
        open={Boolean(disputeBooking)}
        onOpenChange={(v) => {
          if (!v) setDisputeBooking(null);
        }}
        equipmentTitle={disputeBooking?.asset?.title || "Equipment"}
        maxDepositPaise={disputeBooking?.deposit?.amount_paise ?? disputeBooking?.deposit_paise ?? 0}
        onSubmit={handleSubmitDispute}
        isPending={bookingActionMutation.isPending}
      />

      {/* Partner Cancel Reservation Dialog (GAP-R-13 / W-037) */}
      <PartnerCancelDialog
        open={Boolean(cancelBooking)}
        onOpenChange={(v) => {
          if (!v) setCancelBooking(null);
        }}
        equipmentTitle={cancelBooking?.asset?.title || "Equipment"}
        onSubmit={handleSubmitCancel}
        isPending={bookingActionMutation.isPending}
      />

      {/* Booking Detail Drawer (W-038) */}
      <RentalBookingDetailSheet
        booking={detailBooking}
        open={Boolean(detailBooking)}
        onOpenChange={(v) => {
          if (!v) setDetailBooking(null);
        }}
        onHandover={handleStartHandover}
        onReturn={handleReturn}
        onReleaseDeposit={handleReleaseDeposit}
        onDisputeDeposit={handleOpenDispute}
        onCancelBooking={handleOpenCancel}
      />
    </View>
  );
}
