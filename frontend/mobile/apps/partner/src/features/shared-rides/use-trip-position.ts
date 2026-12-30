import * as Location from "expo-location";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking } from "react-native";

import { asSent, startTripLocation, stopTripLocation } from "./trip-location";

/** Where the phone is now, or null when the driver hasn't allowed it. */
export async function currentPlace() {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) return null;
  const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return asSent(coords);
}

/** Ask for the location, or open the phone's settings once it no longer asks. */
export async function allowLocation(): Promise<void> {
  const asked = await Location.requestForegroundPermissionsAsync();
  if (!asked.granted && !asked.canAskAgain) await Linking.openSettings();
}

const UNDER_WAY = ["HEADING", "AT_STOP", "ON_ROAD"];

/**
 * While the trip is under way, passengers see where the car is. Leaving the screen changes
 * nothing; the end of the trip stops it. `off` is true when the phone won't say where it is, and
 * it is tried again whenever the driver comes back to the app, for example from the settings.
 * `null` is no trip at all; leave it `undefined` while that isn't known yet.
 */
export function useTripPosition(ride: { id: string; status: string } | null | undefined): {
  off: boolean;
  retry: () => void;
} {
  const [off, setOff] = useState(false);
  const id = ride?.id;
  const known = ride !== undefined;
  const moving = Boolean(ride && UNDER_WAY.includes(ride.status));

  const start = useCallback(() => {
    if (!id) return;
    void startTripLocation(id).then((started) => setOff(!started));
  }, [id]);

  useEffect(() => {
    if (!known) return;
    if (!moving) {
      void stopTripLocation(id);
      return;
    }
    start();
    const back = AppState.addEventListener("change", (state) => {
      if (state === "active") start();
    });
    return () => back.remove();
  }, [id, known, moving, start]);

  return { off: moving && off, retry: start };
}
