// Where Back leads in self-drive. A page that is done with goes back to the one it came from
// (`dismissTo`), never becomes a second copy of it (`replace`), so one Back always moves.
import { SELF_DRIVE_PATH } from "@vsolve/query/self-drive";
import type { Href, ImperativeRouter } from "expo-router";

const HOMES = {
  rides: "/rides/start?tab=RENTAL",
  rentals: "/rentals",
} as const;

// Which page the customer came in from. Kept here, not in a screen: these tabs keep one page
// mounted, so no screen lives long enough to remember it. Opened by its address: Pick up & Drop.
let home: keyof typeof HOMES = "rides";

export function cameIntoSelfDriveFrom(page: keyof typeof HOMES) {
  home = page;
}

/** Where Back on the vehicle list goes. */
export const selfDriveHome = (): string => HOMES[home];

/**
 * A booking just made: the vehicle, collection and payment steps close behind it, so Back goes to
 * the vehicle list and never walks through booking the same vehicle again.
 */
export function openNewBooking(router: Pick<ImperativeRouter, "dismissTo" | "push">, path: string) {
  router.dismissTo(SELF_DRIVE_PATH as Href);
  router.push(path as Href);
}
