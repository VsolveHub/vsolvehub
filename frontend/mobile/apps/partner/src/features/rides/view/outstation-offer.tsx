// P3, a request for a private outstation trip. The screen behind it (ride-offer-screen) rings,
// counts down and sends the answer; this is only how it looks.
import { formatMoney, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { Timer, Wallet } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { Action, Between, Heading, Line, LinkButton, Note, Page, Panel, Small, Tag } from "@/features/shared-rides/kit";
import { countdownText } from "@/features/shared-rides/model";
import { OwnerMap, RouteSheet } from "@/features/shared-rides/owner-map";

import type { RideOffer } from "../queries";
import { vehicleLabel } from "./captain-kit";
import { CaptainHelp, placeParts, TripPath, useMapRoute, useTripStops } from "./outstation-parts";

export function OutstationRequest({
  offer,
  seconds,
  accepting,
  declining,
  error,
  onAccept,
  onDecline,
}: {
  offer: RideOffer;
  /** Left to answer, on the server's clock. */
  seconds: number;
  accepting: boolean;
  declining: boolean;
  error: unknown;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const route = useMapRoute(offer, "");
  const stops = useTripStops(offer);
  const via = offer.stops?.[0];
  // Said only when it is exactly what the price is made of: a short trip costs the minimum.
  const rate = offer.billed_km ? offer.fare_paise / offer.billed_km : 0;
  const end = route.stops[route.stops.length - 1];
  return (
    <Page
      title={t("rides.out.request")}
      backTo="/rides"
      actions={<CaptainHelp />}
      footer={
        <>
          <LinkButton
            danger
            label={t(declining ? "rides.offer.declining" : "rides.offer.decline")}
            onPress={() => (accepting || declining ? undefined : onDecline())}
          />
          <Action label={t("rides.out.acceptTrip")} busy={accepting} disabled={declining} onPress={onAccept} />
        </>
      }
    >
      <View className="-mx-4 -mt-4">
        <OwnerMap
          short
          ride={route}
          label={via ? t("rides.out.via", { place: placeParts(via.address).name }) : null}
          onExpand={() => setOpen(true)}
        />
      </View>
      <Panel>
        <Between>
          <Heading>{t("rides.out.acceptWithin")}</Heading>
          <View accessible accessibilityLabel={t("rides.offer.secondsLeft", { count: seconds })}>
            <Tag tone="warn" icon={Timer} label={countdownText(seconds * 1000)} />
          </View>
        </Between>
      </Panel>
      {error ? <Note tone="danger">{describeError(error, "mutation").message}</Note> : null}
      <TripPath trip={offer} />
      <Panel>
        <Line
          label={t("rides.out.rate", { vehicle: vehicleLabel(t, offer.vehicle_type) })}
          value={rate && rate % 100 === 0 ? t("rides.out.perKm", { price: formatMoney(rate) }) : formatMoney(offer.fare_paise)}
        />
        <Line
          label={t("rides.places.pickup")}
          value={t("rides.offer.away", { distance: `${(offer.pickup_distance_m / 1000).toFixed(1)} km` })}
        />
        <Small>{t("rides.trip.tolls")}</Small>
      </Panel>
      <Note icon={Wallet}>{t("rides.out.collect")}</Note>
      {end ? <RouteSheet ride={route} stops={stops} to={end} open={open} onClose={() => setOpen(false)} /> : null}
    </Page>
  );
}
