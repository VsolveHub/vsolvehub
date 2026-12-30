import { useCallback } from "react";
import { Share } from "react-native";

import { shareText, type SharedBooking } from "./model";

/** Sends the trip, driver and car to someone. Never the boarding PIN. */
export function useShareTrip(booking: SharedBooking): () => void {
  return useCallback(() => void Share.share({ message: shareText(booking) }).catch(() => undefined), [booking]);
}
