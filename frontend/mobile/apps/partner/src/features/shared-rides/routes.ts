/** Every car owner page lives under here. */
const BASE = "/shared-rides";

export const OWNER = {
  home: BASE,
  join: "/apply",
  post: `${BASE}/post`,
  rides: `${BASE}/rides`,
  requests: `${BASE}/requests`,
  earnings: `${BASE}/earnings`,
  safety: `${BASE}/safety`,
  me: `${BASE}/me`,
  documents: `${BASE}/documents`,
  payout: `${BASE}/payout`,
  alerts: `${BASE}/alerts`,
} as const;

export type RidePage = "edit" | "cancel" | "trip" | "receipt";

export const ownerRide = (id: string, page?: RidePage) => `${BASE}/ride/${id}${page ? `/${page}` : ""}`;
export const ownerRequest = (rideId: string, bookingId: string) => `${BASE}/ride/${rideId}/request/${bookingId}`;
export const ownerChat = (bookingId: string, rideId: string) => `${BASE}/chat/${bookingId}?ride=${rideId}`;
