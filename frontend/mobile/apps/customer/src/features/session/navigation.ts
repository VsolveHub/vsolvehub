const GATED_PREFIXES = [
  "/engagements",
  "/activity",
  "/ai-chat",
  "/projects",
  "/account",
  "/notifications",
  "/requests",
  "/bookings",
  "/jobs",
  "/rentals/mine",
  "/rentals/self-drive/licence",
  "/rides/outstation/booking",
  "/rentals/self-drive/handover",
  "/rentals/self-drive/checkout",
  "/rentals/self-drive/bookings",
  "/stays/mine",
  "/listings/profile",
];

export function requiresCustomerSignIn(pathname: string): boolean {
  return GATED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

const DYNAMIC_SEGMENT = /^\[(?:\.\.\.)?([^\]]+)\]$/;

/**
 * The screen the customer is on, query included (`/catalog/manpower?tile=housekeeping`), so a
 * sign-in detour can put them back exactly where they were. A param that fills a dynamic segment
 * (`[category]`) is already in the path and is not repeated as a query.
 */
export function currentHref(
  pathname: string,
  segments: readonly string[],
  params: Readonly<Record<string, string | string[] | undefined>>,
): string {
  const pathParams = new Set(segments.map((segment) => DYNAMIC_SEGMENT.exec(segment)?.[1]));
  const query = Object.entries(params).flatMap(([key, value]) => {
    if (pathParams.has(key) || value === undefined) return [];
    const values = Array.isArray(value) ? value : [value];
    return values.map((entry) => `${encodeURIComponent(key)}=${encodeURIComponent(entry)}`);
  });
  return query.length > 0 ? `${pathname}?${query.join("&")}` : pathname;
}

/** Bookings tab is `/activity` and stays selected on `/bookings…`. */
export function isCustomerTabActive(tabHref: string, pathname: string): boolean {
  if (tabHref === "/activity") {
    return pathname === "/activity" || pathname.startsWith("/activity/") || pathname === "/bookings" || pathname.startsWith("/bookings/");
  }
  if (tabHref === "/") return pathname === "/";
  return pathname === tabHref || pathname.startsWith(`${tabHref}/`);
}
