import { useLocalSearchParams } from "expo-router";

import { BookingStatusScreen } from "@/features/tracking/booking-status-screen";

/**
 * `https://www.vsolvehub.com/t?c=<code>`: a booking's status link as the messages send it. Airtel's
 * DLT whitelists a dynamic link by its fixed part ending in "?", so the code travels in the query;
 * `&receipt=1` is the payment SMS, leading with the receipt.
 */
export default function Screen() {
  const { c, receipt } = useLocalSearchParams<{ c?: string; receipt?: string }>();
  return <BookingStatusScreen code={String(c ?? "")} showReceipt={receipt === "1"} />;
}
