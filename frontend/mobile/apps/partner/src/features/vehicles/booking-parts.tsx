import { keepTogether } from "@vsolve/query/vehicle-booking";
import { callNumber, partnerMoment, type PartnerRental } from "@vsolve/query/partner-vehicle-booking";
import { useT, useTranslator } from "@vsolve/mobile-ui";
import { CalendarDays, Phone, UserRound } from "lucide-react-native";
import type { ReactNode } from "react";
import { Linking, View } from "react-native";

import { CarPhoto, IconDisk, InfoRow, Pair, Panel, RoundButton, Rule } from "./vehicle-kit";

/** Pieces the partner's booking pages share. */

export const callCustomer = (rental: PartnerRental) => () =>
  void Linking.openURL(`tel:${callNumber(rental)}`);

/** Who has the booking, and a button to call them. */
export function CustomerRow({ rental, detail }: { rental: PartnerRental; detail?: string }) {
  const t = useT();
  return (
    <View className="flex-row items-center gap-3">
      <IconDisk icon={UserRound} />
      <Pair title={rental.customer_name} detail={detail} />
      <RoundButton
        soft
        icon={Phone}
        label={t("vehicles.booking.call", { name: rental.customer_name })}
        onPress={callCustomer(rental)}
      />
    </View>
  );
}

/** "14 Jan – 16 Jan · 10:00 am", or both times where they differ. */
export function tripDates(rental: Pick<PartnerRental, "starts_at" | "ends_at">, locale: string): string {
  const [start, end] = [partnerMoment(rental.starts_at, locale), partnerMoment(rental.ends_at, locale)];
  const [from, at, ...more] = start.split(", ");
  const [until, back] = end.split(", ");
  return keepTogether(
    from && until && at && at === back && more.length === 0 ? `${from} – ${until} · ${at}` : `${start} – ${end}`,
  );
}

/** The booked vehicle: its number, or the booked time with `dates`. */
export function BookedVehicle({ rental, dates = false, end }: { rental: PartnerRental; dates?: boolean; end?: ReactNode }) {
  const { locale } = useTranslator();
  return (
    <View className="flex-row items-center gap-2.5">
      <CarPhoto url={rental.vehicle.cover_url || null} />
      <Pair
        title={rental.vehicle.title}
        detail={dates ? tripDates(rental, locale) : rental.registration_number}
      />
      {end}
    </View>
  );
}

/** The booking in one card: the vehicle, when it is out, and the number to read out. */
export function TripCard({ rental }: { rental: PartnerRental }) {
  const t = useT();
  const { locale } = useTranslator();
  return (
    <Panel>
      <BookedVehicle rental={rental} />
      <Rule />
      <InfoRow
        icon={CalendarDays}
        title={tripDates(rental, locale)}
        detail={`${t("vehicles.v3.days", { count: rental.days })} · #${rental.reference}`}
      />
    </Panel>
  );
}
