// The pieces the booking pages share: the trip in short, its price, and the frame around loading.
import { Text, formatMoney } from "@vsolve/mobile-ui";
import { Users } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useSharedBooking } from "./api";
import { Between, Heading, Line, PageState, Panel, Small, Tag } from "./kit";
import { moment, policyRows, routeTitle, seatsText, type SharedBooking, type SharedPolicy } from "./model";
import { BOOKINGS_PATH } from "./routes";

/** A booking page: loading, not found, or the page itself. */
export function WithBooking({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: (booking: SharedBooking, stale: boolean, refetch: () => void, refreshing: boolean) => ReactNode;
}) {
  const booking = useSharedBooking(id);
  if (booking.data) {
    return <>{children(booking.data, booking.isError, () => void booking.refetch(), booking.isRefetching)}</>;
  }
  if (booking.isPending) return <PageState title={title} backTo={BOOKINGS_PATH} />;
  return <PageState title={title} backTo={BOOKINGS_PATH} error={booking.error} onRetry={() => void booking.refetch()} />;
}

export function BookingSummary({ booking }: { booking: SharedBooking }) {
  return (
    <Panel>
      <Between>
        <Tag icon={Users} label="Shared trip" />
        <Small>{`#${booking.code}`}</Small>
      </Between>
      <Heading>{routeTitle(booking.start.town, booking.end.town)}</Heading>
      <Line label={moment(booking.start.planned_at)} value={seatsText(booking.seats)} />
    </Panel>
  );
}

/** What it comes to, as the server worked it out. */
export function priceRows(booking: SharedBooking): { label: string; paise: number }[] {
  return [
    {
      label: `${formatMoney(booking.seat_price_paise)} × ${seatsText(booking.seats_at_start)}`,
      paise: booking.seat_price_paise * booking.seats_at_start,
    },
    { label: "Platform fee", paise: booking.platform_fee_paise },
    { label: "Tax", paise: booking.tax_paise },
  ];
}

export function PriceCard({ booking }: { booking: SharedBooking }) {
  const paid = booking.paid_paise > 0;
  return (
    <Panel>
      {priceRows(booking).map((row) => (
        <Line key={row.label} label={row.label} value={formatMoney(row.paise)} />
      ))}
      {booking.coupon_discount_paise ? (
        <Line label="Coupon" value={`−${formatMoney(booking.coupon_discount_paise)}`} />
      ) : null}
      {booking.coin_discount_paise ? <Line label="V Coins" value={`−${formatMoney(booking.coin_discount_paise)}`} /> : null}
      <Line
        strong
        label={paid ? "Paid online" : "Total"}
        value={formatMoney(paid ? booking.paid_paise : booking.total_paise)}
      />
    </Panel>
  );
}

export function PolicyCard({ policy }: { policy: SharedPolicy }) {
  return (
    <Panel>
      <Heading>Cancellation policy</Heading>
      <View className="gap-2">
        {policyRows(policy).map((row) => (
          <Line key={row.label} label={row.label} value={row.value} />
        ))}
      </View>
      <Text className="text-xs text-text-secondary">
        The platform fee is refunded if you cancel all seats over {policy.full_refund_hours} hours ahead or the driver
        cancels.
      </Text>
    </Panel>
  );
}
