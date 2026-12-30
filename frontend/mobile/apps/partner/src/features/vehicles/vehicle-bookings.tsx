import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  PARTNER_BOOKINGS_PATH,
  PARTNER_TABS,
  partnerBookingPath,
  partnerStage,
  stageActionKey,
  stageLabelKey,
  type PartnerRental,
  type PartnerRentalTab,
  type PartnerStage,
} from "@vsolve/query/partner-vehicle-booking";
import { usePartnerRentals } from "@vsolve/query/partner-vehicle-booking-api";
import { useVehicleDashboard } from "@vsolve/query/vehicle-after-api";
import { getApiClient } from "@vsolve/mobile-core";
import { ErrorState, formatMoney, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import {
  CalendarDays,
  CalendarPlus,
  ClipboardCheck,
  Clock3,
  KeyRound,
  RotateCcw,
  Truck,
  type LucideIcon,
} from "lucide-react-native";
import { useState } from "react";

import { BookedVehicle, CustomerRow } from "./booking-parts";
import {
  AmountLine,
  EmptyList,
  InfoRow,
  LoadingCards,
  Outline,
  Panel,
  Rule,
  Tabs,
  VehicleScreen,
} from "./vehicle-kit";
import { VehicleSections } from "./vehicle-sections";

/** What the card opens the booking for. Any other stage keeps its own words. */
const NEXT: Partial<Record<PartnerStage, { icon: LucideIcon; label: string }>> = {
  confirmed: { icon: KeyRound, label: "vehicles.booking.startHandover" },
  out: { icon: KeyRound, label: "vehicles.booking.startHandover" },
  onRent: { icon: Clock3, label: "vehicles.v3.viewRental" },
  returned: { icon: ClipboardCheck, label: "vehicles.v3.viewReturn" },
};
/** The stages the action already says. */
const SAID: readonly PartnerStage[] = ["confirmed", "paid", "out", "onRent", "returned"];

function BookingCard({ rental }: { rental: PartnerRental }) {
  const t = useT();
  const router = useRouter();
  const stage = partnerStage(rental);
  const refund = stage === "ended" && rental.refund && rental.refund.amount_paise > 0 ? rental.refund : null;
  const next = refund
    ? { icon: RotateCcw, label: refund.done ? "vehicles.v3.refundSent" : "vehicles.v3.refundStarted" }
    : (NEXT[stage] ?? { icon: stage === "ended" ? RotateCcw : Truck, label: stageActionKey(stage) });
  return (
    <Panel>
      <CustomerRow rental={rental} detail={`#${rental.reference}`} />
      <Rule />
      <BookedVehicle rental={rental} dates />
      <AmountLine label={t("vehicles.booking.earn")} value={formatMoney(rental.earn_paise)} />
      <Rule />
      <InfoRow
        icon={next.icon}
        title={t(next.label)}
        detail={SAID.includes(stage) || refund ? undefined : t(stageLabelKey(stage))}
        onPress={() => router.push(partnerBookingPath(rental.id) as never)}
      />
    </Panel>
  );
}

/** The customers who asked for more days: they wait for an answer, as the requests do. */
function useExtensionRequests(shown: boolean) {
  const dashboard = useVehicleDashboard(getApiClient(), shown);
  return shown ? (dashboard.data?.attention ?? []).filter((item) => item.kind === "EXTENSION") : [];
}

/** P21. */
export function VehicleBookings({ initialTab }: { initialTab: PartnerRentalTab }) {
  const t = useT();
  const router = useRouter();
  const [tab, setTab] = useState(initialTab);
  const query = usePartnerRentals(getApiClient(), tab);
  const extensions = useExtensionRequests(tab === "requests");
  const rentals = query.data?.pages.flatMap((page) => page.results) ?? [];
  return (
    <VehicleScreen
      aboveDock
      title={t("vehicles.v3.rentals")}
      refreshing={query.isRefetching && !query.isFetchingNextPage}
      onRefresh={() => void query.refetch()}
    >
      <VehicleSections current={PARTNER_BOOKINGS_PATH} />
      <Tabs
        label={t("vehicles.booking.filter")}
        options={PARTNER_TABS.map((value) => ({ value, label: t(`vehicles.booking.tab.${value}`) }))}
        value={tab}
        onChange={setTab}
      />
      {query.isPending ? (
        <LoadingCards label={t("vehicles.booking.loading")} />
      ) : query.isError && rentals.length === 0 ? (
        <ErrorState
          title={t("vehicles.booking.loadFailed")}
          message={friendlyErrorMessage(query.error, t("vehicles.nothingChanged"))}
          actionLabel={t("vehicles.retry")}
          onAction={() => void query.refetch()}
        />
      ) : rentals.length === 0 && extensions.length === 0 ? (
        <EmptyList icon={CalendarDays} title={t(`vehicles.booking.empty.${tab}`)}>
          <Outline label={t("vehicles.v3.viewDashboard")} onPress={() => router.replace("/home" as never)} />
        </EmptyList>
      ) : (
        <>
          {rentals.map((rental) => (
            <BookingCard key={rental.id} rental={rental} />
          ))}
          {extensions.map((item) => (
            <Panel key={item.booking_id}>
              <InfoRow
                icon={CalendarPlus}
                title={t("vehicles.road.extension.title")}
                detail={item.vehicle_title}
                onPress={() => router.push(partnerBookingPath(item.booking_id ?? "") as never)}
              />
            </Panel>
          ))}
        </>
      )}
      {query.hasNextPage ? (
        <Outline
          label={t("vehicles.booking.more")}
          busy={query.isFetchingNextPage}
          onPress={() => void query.fetchNextPage()}
        />
      ) : null}
    </VehicleScreen>
  );
}
