import "server-only";

import { createPublicApi } from "@/lib/api/public";

/** The Pick up & Drop section's id on /terms. */
export const PICK_UP_AND_DROP_TERMS_ID = "pick-up-and-drop";

/**
 * Whether /terms carries the Pick up & Drop section: only once Rides is open to everyone
 * (`RIDES_ACCESS=everyone`, the launch). Asked as a signed-out visitor, so testers see the same
 * page as everyone else. If the API can't be reached the section stays out: terms for a service
 * that is not offered yet must not appear by accident.
 */
export async function ridesTermsPublished(): Promise<boolean> {
  try {
    const { data } = await createPublicApi({ revalidate: 300 }).GET("/api/v1/rides/access/");
    return data?.open === true;
  } catch {
    return false;
  }
}
