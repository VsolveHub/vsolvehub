// The addresses of the Outstation screens, in one place.
const BASE = "/rides/outstation";

export const OUTSTATION_HOME = { pathname: "/rides/start", params: { tab: "OUTSTATION" } } as const;
export const FIND_PATH = `${BASE}/find`;
export const BOOKINGS_PATH = `${BASE}/bookings`;
export const PRIVATE_PATH = `${BASE}/private`;
export const CARS_PATH = `${BASE}/cars`;

interface Section {
  rideId: string;
  from: string;
  to: string;
}

const section = ({ from, to }: Section) => (from && to ? `?from=${from}&to=${to}` : "");

export const ridePath = (at: Section) => `${BASE}/ride/${at.rideId}${section(at)}`;
export const driverPath = (at: Section) => `${BASE}/ride/${at.rideId}/driver${section(at)}`;
export const passengersPath = (at: Section) => `${BASE}/ride/${at.rideId}/passengers${section(at)}`;

export type BookingPage =
  | "pay"
  | "track"
  | "details"
  | "chat"
  | "safety"
  | "cancel"
  | "refund"
  | "help"
  | "receipt";

export const bookingPath = (id: string, page?: BookingPage) => `${BASE}/booking/${id}${page ? `/${page}` : ""}`;
export const disputePath = (id: string) => `${bookingPath(id, "help")}?dispute=1`;

export const privateTripPath = (id: string) => `/rides/ride/${id}`;
export const privateDetailsPath = (id: string) => `/rides/trip/${id}`;
