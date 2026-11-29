// Ported from frontend/apps/customer/features/checkout/reasons.ts (the area-paused reason only)

/** The serviceability reason code for an area where Operations has paused new bookings. */
export const AREA_PAUSED = "SERVICE_AREA_PAUSED";

/** What a customer sees when an area is paused. Kept in one place so every screen says the same. */
export const AREA_PAUSED_MESSAGE =
  "We've paused new bookings in this area for now. Please check back later.";
