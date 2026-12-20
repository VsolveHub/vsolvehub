// Ported from frontend/apps/customer/features/stays/model.ts
import type { Schemas } from "@vsolve/api-client";

export type StayProperty = Schemas["Property"];
export type StayPropertySummary = Schemas["PropertySummary"];
export type StayUnit = Schemas["Unit"];
export type StayEnquiry = Schemas["StayEnquiry"];
export type StayQuote = Schemas["StayQuoteResponse"];

/** A configuration is independently priced; selectors must distinguish it from siblings. */
export function roomConfigurationName(unit: Pick<StayUnit, "name" | "configuration_name">): string {
  return unit.configuration_name ? `${unit.name} · ${unit.configuration_name}` : unit.name;
}

export function roomConfigurationFacilities(attributes: unknown): string[] {
  const a = attributes && typeof attributes === "object" && !Array.isArray(attributes)
    ? attributes as Record<string, unknown> : {};
  return [
    typeof a.ac === "string" ? a.ac : null,
    a.balcony === "Private" ? "Private balcony" : a.balcony === "Shared" ? "Shared balcony" : null,
    typeof a.bathroom === "string" ? `${a.bathroom} bathroom` : null,
    typeof a.furnishing === "string" ? a.furnishing : null,
    ...(Array.isArray(a.facilities) ? a.facilities.filter((s): s is string => typeof s === "string") : []),
  ].filter((s): s is string => Boolean(s));
}

export interface StayFilterParams {
  /** Comma-separated house rules, such as "pets,no_curfew". */
  rules?: string;
  stay_length?: StayLength;
  radius_km?: number;
  floor?: StayFloor;
  layout?:string;
  furnishing?:StayFurnishing;
  amenities?:string;
  attached_bathroom?:boolean;
  available_now?:boolean;
  check_in?:string;
  check_out?:string;
  q?: string;
  location?: string;
  sharing_count?: number;
  ac?: boolean;
  food?: boolean;
  min_price?: number;
  max_price?: number;
  price_period?: PricePeriod;
  tenant_preference?: string;
  service?: string;
  sort?: string;
  /** A searched point: results within 25 km, nearest first. Both or neither. */
  lat?: number;
  lng?: number;
  limit?: number;
  offset?: number;
}

/** The server refuses larger photos; checking first spares a slow upload that would fail. */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const PHOTO_TOO_LARGE = "Each photo must be 10 MB or smaller.";
export const MAX_REVIEW_PHOTOS = 5;

/** A review's photo links, which the API types loosely (a JSON list). */
export function reviewPhotoUrls(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((url): url is string => typeof url === "string") : [];
}

export function formatPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** What a stay's rate is quoted per. Stays are never paid online; this is for display. */
export type PricePeriod = "HOUR" | "DAY" | "NIGHT" | "WEEK" | "MONTH";

export function pricePeriodOf(value: string | undefined | null): PricePeriod {
  return value && ["HOUR", "DAY", "NIGHT", "WEEK", "MONTH"].includes(value) ? value as PricePeriod : "MONTH";
}

/** "₹9,000 / month" or "₹2,500 / night". */
export function formatRate(paise: number, period: PricePeriod): string {
  return `${formatPaise(paise)}/${period.toLowerCase()}`;
}

/** Every host-entered period, in its original order. */
export function unitPriceText(unit: StayUnit): string {
  return unit.prices.map((price, index) =>
    `${formatRate(price.amount_paise, price.period)}${index === 0 ? unit.price_basis === "PER_BED" ? " per bed" : " per room" : ""}`,
  ).join(" · ") || "Price on enquiry";
}

export function startingPriceText(property: Pick<StayProperty, "starting_price">): string {
  return property.starting_price
    ? formatRate(property.starting_price.amount_paise, property.starting_price.period)
    : "Price on enquiry";
}

/**
 * What a guest needs to know about who is in a room, by how the stay type lets its rooms:
 * a hotel room is taken whole ("Up to 3 guests"); a PG room is let by the bed
 * ("2 sharing", or "Private room" when nobody shares it).
 */
export function roomOccupancyLabel(
  unit: { sharing_count?: number; max_guests?: number },
  roomStyle: string | undefined | null,
): string {
  if (roomStyle === "PRIVATE") {
    const guests = unit.max_guests ?? 1;
    return `Up to ${guests} guest${guests === 1 ? "" : "s"}`;
  }
  const sharing = unit.sharing_count ?? 1;
  return sharing === 1 ? "Private room" : `${sharing} sharing`;
}

/** "3 months", "1 night". */
export function stayLengthLabel(length: number, period: PricePeriod): string {
  const unit = period.toLowerCase();
  return `${length} ${unit}${length === 1 ? "" : "s"}`;
}

export function calculateNights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 1;
  const s = new Date(checkIn);
  const e = new Date(checkOut);
  const diffTime = e.getTime() - s.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(1, isNaN(diffDays) ? 1 : diffDays);
}

export function getEnquiryStatusBadge(status?: string): {
  label: string;
  tone: "success" | "warning" | "neutral" | "brand" | "danger";
} {
  switch ((status ?? "").toUpperCase()) {
    case "SUBMITTED":
      return { label: "Sent · The host will call you", tone: "brand" };
    case "RESPONDED":
      return { label: "Host Responded", tone: "success" };
    case "DECLINED":
      return { label: "Not available", tone: "danger" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "danger" };
    case "CONFIRMED":
      return { label: "Booked", tone: "success" };
    case "WITHDRAWN":
      return { label: "Withdrawn", tone: "neutral" };
    case "COMPLETED": return {label:"Stay completed",tone:"success"};
    case "NO_SHOW": return {label:"Didn't move in",tone:"neutral"};
    case "EXPIRED":
      return { label: "Expired", tone: "neutral" };
    default:
      return { label: status ?? "Submitted", tone: "neutral" };
  }
}

/** "2 rooms available" / "1 bed available" — what a guest reads under a room type. */
export function availabilityLabel(count: number | undefined, roomStyle?: string | null): string {
  const n = Math.max(count ?? 0, 0);
  const word = roomStyle === "SHARED" ? "bed" : "room";
  return `${n} ${word}${n === 1 ? "" : "s"} available`;
}

/** "17:00:00" → "5 PM", "10:30:00" → "10:30 AM". */
export function formatVisitTime(value: string | undefined | null): string {
  if (!value) return "";
  const [h = "0", m = "0"] = value.split(":");
  const hour = Number(h);
  const minute = Number(m);
  const suffix = hour < 12 ? "AM" : "PM";
  const display = hour % 12 || 12;
  return minute ? `${display}:${String(minute).padStart(2, "0")} ${suffix}` : `${display} ${suffix}`;
}

export function visitWindowLabel(start?: string | null, end?: string | null): string {
  return `${formatVisitTime(start)} – ${formatVisitTime(end)}`;
}

/** "2026-10-12" → "Sat, 12 Oct". Read as a local calendar day, never shifted by time zone. */
export function visitDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(y!, m! - 1, d!, 12);
  return date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

export function getVisitStatusBadge(status?: string): {
  label: string;
  tone: "success" | "neutral" | "info" | "danger";
} {
  switch (status) {
    case "REQUESTED":
      return { label: "Waiting for the owner", tone: "info" };
    case "ACCEPTED":
      return { label: "🟢 Visit accepted", tone: "success" };
    case "DECLINED":
      return { label: "🔴 Schedule not accepted", tone: "danger" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "neutral" };
    case "COMPLETED": return {label:"Stay completed",tone:"success"};
    case "NO_SHOW": return {label:"Didn't move in",tone:"neutral"};
    case "EXPIRED":
      return { label: "Expired", tone: "neutral" };
    default:
      return { label: status ?? "Requested", tone: "neutral" };
  }
}

/** Shown wherever money comes up: stays are paid to the owner, never to V Solve Hub. */
export const DIRECT_PAYMENT_NOTE =
  "Payment is made directly to the property owner. V Solve Hub does not collect the room rent.";

/** "+919955550001" → "+91 99555 50001"; anything else is shown as given. */
export function formatPhone(value: string | undefined | null): string {
  const raw = (value ?? "").trim();
  const match = /^\+91(\d{5})(\d{5})$/.exec(raw);
  return match ? `+91 ${match[1]} ${match[2]}` : raw;
}

// ---------------------------------------------------------------------------------------------
// App only. The app's queries and screens read these from here; on the website the types live
// in queries.ts and looks.ts, and the values inside the components that use them.
// ---------------------------------------------------------------------------------------------

export type StayReservation = Schemas["StayReservation"];
export type StayVisit = Schemas["StayVisit"];
export type StayVisitSlot = Schemas["StayVisitSlot"];
export type StayReview = Schemas["StayReview"];
export type StayLook = Schemas["RoomLook"];
export type StayTaxonomyCategory = Schemas["StayTaxonomySubcategory"];
export type StayTaxonomyService = Schemas["StayTaxonomyService"];

/** Matches the customer website's DD/MM/YYYY booking dates without shifting date-only values. */
export function formatStayBookingDate(value?: string): string {
  if (!value) return "";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12)
    : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export const SLIDER_MIN_PAISE = 0;
export const SLIDER_MAX_PAISE = 2_000_000; // ₹20,000

export const TENANT_PREFERENCES = [
  { value: "", label: "Anyone" },
  { value: "BACHELOR_MALE", label: "Men" },
  { value: "BACHELOR_FEMALE", label: "Women" },
  { value: "FAMILY", label: "Family" },
  { value: "WORKING_PROFESSIONAL", label: "Working professionals" },
  { value: "STUDENT", label: "Students" },
] as const;

export const SORT_OPTIONS = [
  { value: "newest", label: "Newest First" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
  { value: "rating_desc", label: "Top Rated" },
] as const;

export type StayFurnishing = "furnished" | "semi" | "unfurnished";

/** The extra search filters: room, floor, dates, layout, furnishing, bathroom and amenities. */
export interface StayExtraFilters {
  layout?: string;
  furnishing?: StayFurnishing;
  attachedBathroom: boolean;
  availableNow: boolean;
  amenities: string[];
  /** Guests to a room; 4 means four or more. */
  sharing?: number;
  floor?: StayFloor;
  /** "YYYY-MM-DD". Move-out only counts with a move-in. */
  checkIn?: string;
  checkOut?: string;
  /** Only rooms with a shared bathroom; the opposite of `attachedBathroom`. */
  sharedBathroom?: boolean;
  /** House rules and safety, as `STAY_RULE_FILTERS` keys. */
  rules?: string[];
  stayLength?: StayLength;
  /** With a searched point only: listings this close. */
  radiusKm?: number;
}

export type StayLength = "DAY" | "WEEK" | "MONTH" | "LONG";

export const STAY_LENGTHS: { value: StayLength; label: string }[] = [
  { value: "DAY", label: "Daily" },
  { value: "WEEK", label: "Weekly" },
  { value: "MONTH", label: "Monthly" },
  { value: "LONG", label: "3+ months" },
];

export const STAY_RULE_FILTERS: { key: string; label: string }[] = [
  { key: "no_curfew", label: "No curfew" },
  { key: "visitors", label: "Visitors allowed" },
  { key: "smoking", label: "Smoking allowed" },
  { key: "pets", label: "Pets allowed" },
  { key: "alcohol", label: "Alcohol allowed" },
  { key: "security_guard", label: "Security guard" },
];

export const STAY_RADII = [1, 3, 5, 10, 20] as const;

export const EMPTY_EXTRA_FILTERS: StayExtraFilters = {
  attachedBathroom: false,
  availableNow: false,
  amenities: [],
};

export const STAY_LAYOUTS = ["1 RK", "1 BHK", "2 BHK", "3 BHK"] as const;
export const STAY_FURNISHING: { value: StayFurnishing; label: string }[] = [
  { value: "furnished", label: "Furnished" },
  { value: "semi", label: "Semi-furnished" },
  { value: "unfurnished", label: "Unfurnished" },
];
export type StayFloor = "ground" | "1" | "2" | "3" | "4plus";

export const STAY_FLOORS: { value: StayFloor; label: string }[] = [
  { value: "ground", label: "Ground" },
  { value: "1", label: "1st" },
  { value: "2", label: "2nd" },
  { value: "3", label: "3rd" },
  { value: "4plus", label: "4th+" },
];

export const STAY_SHARING: { value: number; label: string }[] = [
  { value: 1, label: "Single" },
  { value: 2, label: "Double" },
  { value: 3, label: "Triple" },
  { value: 4, label: "4+ Sharing" },
];

export const STAY_AMENITY_FILTERS: { key: string; label: string }[] = [
  { key: "wifi", label: "Wi-Fi" },
  { key: "parking", label: "Parking" },
  { key: "lift", label: "Lift" },
  { key: "power_backup", label: "Power backup" },
  { key: "cctv", label: "CCTV" },
  { key: "housekeeping", label: "Housekeeping" },
  { key: "laundry", label: "Laundry" },
  { key: "hot_water", label: "Hot water" },
];

/** The search parameters for the extra filters; an unset filter sends nothing. */
export function extraFilterParams(extras: StayExtraFilters): Partial<StayFilterParams> {
  const checkOut = extras.checkIn && extras.checkOut && extras.checkOut > extras.checkIn
    ? extras.checkOut
    : undefined;
  const params: Partial<StayFilterParams> = {
    layout: extras.layout || undefined,
    furnishing: extras.furnishing,
    attached_bathroom: extras.attachedBathroom ? true : extras.sharedBathroom ? false : undefined,
    amenities: extras.amenities.length ? extras.amenities.join(",") : undefined,
    available_now: extras.availableNow || undefined,
    sharing_count: extras.sharing,
    floor: extras.floor,
    check_in: extras.checkIn || undefined,
    check_out: checkOut,
    rules: extras.rules?.length ? extras.rules.join(",") : undefined,
    stay_length: extras.stayLength,
    radius_km: extras.radiusKm,
  };
  // Leave unset filters out, so they never override the page's own (AC, meals).
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined),
  ) as Partial<StayFilterParams>;
}

/** How many extra filters are on, for the "filters" count. Dates count as one. */
export function extraFilterCount(extras: StayExtraFilters): number {
  return (
    (extras.layout ? 1 : 0) +
    (extras.furnishing ? 1 : 0) +
    (extras.attachedBathroom ? 1 : 0) +
    (extras.availableNow ? 1 : 0) +
    (extras.sharing ? 1 : 0) +
    (extras.floor ? 1 : 0) +
    (extras.checkIn ? 1 : 0) +
    (extras.sharedBathroom ? 1 : 0) +
    (extras.stayLength ? 1 : 0) +
    (extras.radiusKm ? 1 : 0) +
    (extras.rules?.length ?? 0) +
    extras.amenities.length
  );
}

/** "₹99 + GST": a plan's price as guests read it. The Pay button shows the exact total. */
export function gstLine(price: { base_paise: number; gst_paise: number }): string {
  return `${formatPaise(price.base_paise)}${price.gst_paise > 0 ? " + GST" : ""}`;
}
