/**
 * The phone's own location switch, shared by Rides duty and Services Go Online. Moved here from
 * `rides/duty.ts`, which still re-exports both for its screens.
 */
import * as Location from "expo-location";

/** Whether the phone's own location switch (quick settings) is on. Unknown counts as on. */
export async function locationSwitchOn(): Promise<boolean> {
  try {
    return await Location.hasServicesEnabledAsync();
  } catch {
    return true;
  }
}

/**
 * Ask the phone to turn its location switch on, the way a ride app does: Android's own pop-up
 * ("Turn on device location?") and one tap on OK. Declining, or no pop-up, changes nothing: the
 * caller looks at the switch again and says what is needed.
 */
export async function turnOnLocation(): Promise<void> {
  try {
    await Location.enableNetworkProviderAsync();
  } catch {
    // Declined (or Android could not show it).
  }
}
