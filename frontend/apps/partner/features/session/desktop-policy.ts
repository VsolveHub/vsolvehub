import { createContext } from "react";

export const DayReviewContext = createContext(false);

/** Match only the record routes. Crew selection and other actions stay phone-only. */
export function jobDesktopRoutes(pathname: string) {
  const overview = /^\/work\/jobs\/[^/]+\/?$/.test(pathname);
  const day = /^\/work\/jobs\/[^/]+\/days\/[^/]+\/?$/.test(pathname);
  const crew = /^(\/work\/jobs\/[^/]+\/days\/[^/]+)\/crew\/?$/.exec(pathname);
  return { overview, day, crewDayHref: crew?.[1] };
}

/**
 * Which approved partners get the workspace on a computer.
 *
 * Field work (the SERVICES track: technicians and crew) happens on a phone: jobs, navigation
 * and payouts. Stay hosts, rental owners and employers run listings and bookings from a desk,
 * so they get the full workspace on any screen. A track this build doesn't know stays
 * phone-only, the stricter reading.
 */
const DESK_TRACKS = new Set(["STAY_HOST", "RENTAL_OWNER", "EMPLOYER"]);

export function isPhoneOnlyTrack(track: string | null | undefined): boolean {
  return !track || !DESK_TRACKS.has(track);
}

/**
 * The listing workspaces (Stays, Rentals, Careers) run from a desk. A partner of any track who
 * holds one gets the whole workspace on a computer (`PartnerShell`), and lands in it from Home.
 */
const DESK_ROUTE_PREFIXES = ["/stays", "/rentals", "/listings"];

export function isDeskRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return DESK_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
