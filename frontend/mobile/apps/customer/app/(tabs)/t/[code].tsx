import { useLocalSearchParams } from "expo-router";

import { BookingStatusScreen } from "@/features/tracking/booking-status-screen";

/** `https://www.vsolvehub.com/t/<code>`: a booking's status link, opened in the app. */
export default function Screen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  return <BookingStatusScreen code={String(code ?? "")} />;
}
