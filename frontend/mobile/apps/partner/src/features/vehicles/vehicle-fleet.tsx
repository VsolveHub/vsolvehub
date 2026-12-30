import { friendlyErrorMessage } from "@vsolve/query/native";
import type { PartnerRental } from "@vsolve/query/partner-vehicle-booking";
import { usePartnerRentals } from "@vsolve/query/partner-vehicle-booking-api";
import {
  FLEET_FILTERS,
  HOURS_PATH,
  VEHICLES_PATH,
  calendarPath,
  cardActionKey,
  cardPage,
  hasLiveSwitch,
  inFilter,
  stateKey,
  stateTone,
  vehiclePath,
  type FleetFilter,
  type Vehicle,
} from "@vsolve/query/vehicle-listing";
import { usePartnerVehicles, useSelfDriveOpen, useVehicleChanges } from "@vsolve/query/vehicle-listing-api";
import { getApiClient } from "@vsolve/mobile-core";
import { ErrorState, Text, formatMoney, useT, useToast, useTranslator } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { CalendarDays, CarFront, Clock3, Hammer, Plus } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { tripDates } from "./booking-parts";
import { useVehicleHost } from "./use-vehicle-host";
import {
  Action,
  Arrow,
  Between,
  EmptyList,
  LoadingCards,
  Note,
  Outline,
  Pair,
  Panel,
  Rule,
  StateTag,
  SwitchRow,
  Tabs,
  TextAction,
  VehicleHead,
  VehicleScreen,
} from "./vehicle-kit";
import { VehicleSections } from "./vehicle-sections";

/** The next trip of each vehicle, from the first page of what is coming up. */
function useNextTrips(): { of: (vehicleId: string) => PartnerRental | null | undefined } {
  const upcoming = usePartnerRentals(getApiClient(), "upcoming");
  const rentals = upcoming.data?.pages.flatMap((page) => page.results ?? []);
  return {
    of: (vehicleId) => {
      if (!rentals) return undefined;
      const [next] = rentals
        .filter((rental) => rental.vehicle.id === vehicleId)
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      // With more pages to come, "none" is not known yet.
      return next ?? (upcoming.hasNextPage ? undefined : null);
    },
  };
}

function VehicleCard({ vehicle, next }: { vehicle: Vehicle; next: PartnerRental | null | undefined }) {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const { notify } = useToast();
  const { act } = useVehicleChanges(getApiClient(), vehicle.id);
  const live = vehicle.state === "LIVE";
  const trip = next ? tripDates(next, locale) : next === null ? t("vehicles.v3.noTrips") : undefined;
  return (
    <Panel>
      <Pressable
        accessibilityRole="link"
        onPress={() =>
          router.push(vehiclePath(vehicle.id, vehicle.state === "DRAFT" ? cardPage(vehicle) : undefined) as never)
        }
        className="active:opacity-70"
      >
        <VehicleHead vehicle={vehicle} end={<Arrow />} />
      </Pressable>
      <Between>
        <Text className="min-w-0 shrink text-sm font-extrabold tracking-[-0.4px] text-text">
          {vehicle.daily_rate_paise > 0
            ? t("vehicles.perDay", { price: formatMoney(vehicle.daily_rate_paise) })
            : t("vehicles.noPrice")}
        </Text>
        <StateTag tone={stateTone(vehicle.state)} label={t(stateKey(vehicle.state))} />
      </Between>
      <Rule />
      <Between>
        <Pair title={t("vehicles.v3.nextBooking")} detail={trip} />
        {hasLiveSwitch(vehicle.state) ? (
          <SwitchRow
            label={t("vehicles.live")}
            name={t("vehicles.liveFor", { name: vehicle.title })}
            on={live}
            disabled={act.isPending}
            onChange={(on) =>
              act.mutate(on ? "go-live" : "pause", {
                onError: (error) => notify(friendlyErrorMessage(error), "danger"),
              })
            }
          />
        ) : (
          <TextAction
            label={t(cardActionKey(vehicle.state))}
            onPress={() => router.push(vehiclePath(vehicle.id, cardPage(vehicle)) as never)}
          />
        )}
      </Between>
    </Panel>
  );
}

/** P12. Every vehicle of the partner, with its state and the Live switch. */
export function VehicleFleet() {
  const t = useT();
  const router = useRouter();
  const open = useSelfDriveOpen(getApiClient());
  const vehicles = usePartnerVehicles(getApiClient());
  const trips = useNextTrips();
  const { host, pending } = useVehicleHost();
  const [filter, setFilter] = useState<FleetFilter>("ALL");
  const add = () => router.push(`${VEHICLES_PATH}/new` as never);

  const all = vehicles.data ?? [];
  const shown = all.filter((vehicle) => inFilter(vehicle, filter));
  return (
    <VehicleScreen
      aboveDock
      title={t("vehicles.v3.rentals")}
      refreshing={vehicles.isRefetching}
      onRefresh={() => void vehicles.refetch()}
      footer={
        open && all.length > 0 ? <Action icon={Plus} label={t("vehicles.add")} onPress={add} /> : undefined
      }
    >
      <VehicleSections current={VEHICLES_PATH} />
      {vehicles.isPending ? (
        <LoadingCards />
      ) : vehicles.isError && !vehicles.data ? (
        <ErrorState
          title={t("vehicles.loadFailed")}
          message={friendlyErrorMessage(vehicles.error, t("vehicles.nothingChanged"))}
          actionLabel={t("vehicles.retry")}
          onAction={() => void vehicles.refetch()}
        />
      ) : all.length === 0 ? (
        <EmptyList icon={CarFront} title={t(open ? "vehicles.empty.title" : "vehicles.notOpen")}>
          {open ? <Outline label={t("vehicles.add")} onPress={add} /> : null}
        </EmptyList>
      ) : (
        <>
          <Tabs
            label={t("vehicles.filter.label")}
            options={FLEET_FILTERS.map((value) => ({ value, label: t(`vehicles.filter.${value}`) }))}
            value={filter}
            onChange={setFilter}
          />
          {shown.length === 0 ? <Note>{t("vehicles.empty.filter")}</Note> : null}
          {shown.map((vehicle) => (
            <VehicleCard key={vehicle.id} vehicle={vehicle} next={trips.of(vehicle.id)} />
          ))}
          {/* Everyone else has these on the vehicles home. */}
          {host || pending ? null : (
            <View className="flex-row flex-wrap justify-center gap-x-6">
              <TextAction
                icon={CalendarDays}
                label={t("vehicles.page.calendar")}
                onPress={() => router.push(calendarPath() as never)}
              />
              <TextAction
                icon={Clock3}
                label={t("vehicles.page.hours")}
                onPress={() => router.push(HOURS_PATH as never)}
              />
            </View>
          )}
        </>
      )}
      {vehicles.isPending ? null : (
        <TextAction icon={Hammer} label={t("vehicles.v3.tools")} onPress={() => router.push("/rentals" as never)} />
      )}
    </VehicleScreen>
  );
}
