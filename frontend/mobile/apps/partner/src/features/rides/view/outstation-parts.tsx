// What the captain's private outstation pages share (approved V3 previews P3 to P9): the trip's
// card, the rider's row and the header buttons, made of the Outstation kit.
import { formatMoney, useT } from "@vsolve/mobile-ui";
import { CarFront, Headset, Phone } from "lucide-react-native";
import { useMemo } from "react";
import { Linking, View } from "react-native";

import {
  Avatar, Between, HeaderButton, Line, Pair, Panel, Path, RoundButton, Rule, Small, Tag, type PathStop,
} from "@/features/shared-rides/kit";
import { clock, moment } from "@/features/shared-rides/model";
import type { MapRoute } from "@/features/shared-rides/owner-map";
import { openSupportCall } from "@/features/support/contact";

import type { CaptainRide, RideOffer } from "../queries";

/** What a request and a trip under way both say about the journey. */
export type OutstationTrip = Pick<
  RideOffer | CaptainRide,
  | "pickup" | "drop" | "stops" | "pickup_at" | "return_at" | "round_trip" | "trip_distance_m" | "trip_duration_s"
  | "billed_km" | "fare_paise"
>;

/** "LB Nagar Metro, Hyderabad, Telangana" → the place, and the rest of its address. */
export function placeParts(address: string): { name: string; rest: string } {
  const parts = address.split(",").map((part) => part.trim()).filter(Boolean);
  // A door number says nothing alone: "12-3/4, MG Road".
  const take = parts.length > 2 && /^[\d\s/\-#]+[A-Za-z]?$/.test(parts[0]!) ? 2 : 1;
  return { name: parts.slice(0, take).join(", ") || address.trim(), rest: parts.slice(take).join(", ") };
}

/** When a trip that left at `from` reaches the far end, by the road's own time. */
export const reaches = (from: string, seconds: number): string => clock(Date.parse(from) + seconds * 1000);

function stopsOf(trip: OutstationTrip, stopLabel: (at: number) => string): PathStop[] {
  const places = [trip.pickup.address, ...(trip.stops ?? []).map((stop) => stop.address), trip.drop.address];
  const last = places.length - 1;
  return places.map((address, at) => {
    const { name, rest } = placeParts(address);
    return {
      key: `${at}`,
      title: name,
      detail: at > 0 && at < last ? stopLabel(at) : rest || undefined,
      time: !trip.pickup_at
        ? undefined
        : at === 0
          ? clock(trip.pickup_at)
          : at === last
            ? reaches(trip.pickup_at, trip.trip_duration_s)
            : undefined,
    };
  });
}

export function useTripStops(trip: OutstationTrip): PathStop[] {
  const t = useT();
  return stopsOf(trip, (at) => t("rides.out.stop", { at }));
}

/** The trip as the map draws it. */
export function useMapRoute(trip: OutstationTrip, polyline: string): MapRoute {
  const { pickup, drop } = trip;
  return useMemo(
    () => ({
      polyline,
      stops: [pickup, drop].flatMap(({ latitude, longitude }) =>
        latitude === null || longitude === null ? [] : [{ latitude: Number(latitude), longitude: Number(longitude) }],
      ),
    }),
    [polyline, pickup, drop],
  );
}

/** The way, the places, the distance and the fixed fare. */
export function TripPath({ trip }: { trip: OutstationTrip }) {
  const t = useT();
  const km = trip.billed_km ?? Math.round(trip.trip_distance_m / 1000);
  return (
    <Panel>
      <Between>
        <Tag icon={CarFront} label={t(trip.round_trip ? "rides.out.roundTrip" : "rides.out.oneWay")} />
        {trip.pickup_at ? <Small>{moment(trip.pickup_at)}</Small> : null}
      </Between>
      <Path stops={useTripStops(trip)} />
      <Rule />
      <Line label={t("owner.text.106")} value={`${km} km · ${t(trip.round_trip ? "rides.out.return" : "rides.out.oneWay")}`} />
      {trip.round_trip && trip.return_at ? <Line label={t("rides.out.returnPickup")} value={moment(trip.return_at)} /> : null}
      <Line strong label={t("rides.out.fixedFare")} value={formatMoney(trip.fare_paise)} />
    </Panel>
  );
}

/** Who is travelling, and the button that calls them while the server shares their number. */
export function RiderRow({ rider }: { rider: CaptainRide["rider"] }) {
  const t = useT();
  const name = rider.name.trim() || t("rides.details.rider");
  return (
    <View className="flex-row items-center gap-2.5">
      <Avatar name={name} photoUrl={null} />
      <Pair title={name} detail={t("rides.details.rider")} />
      {rider.phone_number ? (
        <RoundButton
          soft
          label={t("rides.home.callRiderNamed", { name: name.split(/\s+/)[0]! })}
          icon={Phone}
          onPress={() => void Linking.openURL(`tel:${rider.phone_number}`)}
        />
      ) : null}
    </View>
  );
}

/** The headset on a captain's page. The car owner's opens the car owner's safety centre. */
export function CaptainHelp() {
  const t = useT();
  return <HeaderButton label={t("owner.v3.callSupport")} icon={Headset} onPress={openSupportCall} />;
}
