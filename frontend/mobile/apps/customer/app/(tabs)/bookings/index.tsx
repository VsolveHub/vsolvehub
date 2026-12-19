import { Redirect, useLocalSearchParams, type Href } from "expo-router";
import { bookingStatusHref, toBookingStatusTab } from "@/features/activity/model/booking-status";

export default function Screen() {
  const { status } = useLocalSearchParams<{ status?: string }>();
  return <Redirect href={bookingStatusHref(toBookingStatusTab(status)) as Href} />;
}
