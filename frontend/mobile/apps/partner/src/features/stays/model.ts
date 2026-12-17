export interface StayTaxonomyVariant {
  id: string;
  slug?: string;
  name?: string;
  property_schema?: { properties?: Record<string, unknown> } & Record<string, unknown>;
  room_schema?: { properties?: Record<string, unknown> } & Record<string, unknown>;
  amenity_options?: { key: string; label: string }[];
  room_name_suggestions?: string[];
}

export interface StayTaxonomySubcategory {
  id: string;
  name: string;
  services: {
    id: string;
    name: string;
    variants: StayTaxonomyVariant[];
  }[];
}

export type StayPropertyType = {
  variant: StayTaxonomyVariant;
  label: string;
  group: string;
};

export function stayPropertyTypes(taxonomy: readonly StayTaxonomySubcategory[]): StayPropertyType[] {
  const types: StayPropertyType[] = [];
  for (const sub of taxonomy) {
    const services = sub.services ?? [];
    const variants = services.flatMap((service) =>
      (service.variants ?? []).map((variant) => ({ service, variant })),
    );
    for (const { service, variant } of variants) {
      types.push({
        variant,
        group: sub.name,
        label: variants.length === 1 ? sub.name : `${sub.name} – ${service.name}`,
      });
    }
  }
  return types;
}

export interface StayUnitMedia {
  id: string;
  url: string;
  display_order?: number;
  caption?: string;
}

export interface StayLookMedia {
  id: string;
  url: string;
  display_order?: number;
}

export interface StayLook {
  id: string;
  name: string;
  display_name: string;
  display_order: number;
  media: StayLookMedia[];
  available_count: number;
  room_count: number;
}

export interface StayRoom {
  id: string;
  number: string;
  status?: "AVAILABLE" | "UNAVAILABLE" | "BOOKED" | string;
  available?: boolean;
  occupant_name?: string | null;
  look?: string | null;
}

export interface StayUnit {
  id: string;
  name: string;
  nightly_rate_paise: number;
  sharing_count?: number;
  quantity?: number;
  available_count?: number;
  max_guests?: number;
  is_active?: boolean;
  image_urls?: string[];
  media?: StayUnitMedia[];
  room_numbers?: string[];
  rooms?: StayRoom[];
  looks?: StayLook[];
  attributes?: Record<string, unknown>;
}

export interface StayPropertyMedia {
  id: string;
  url: string;
  caption?: string;
  display_order?: number;
}

export interface VisitSlotRow {
  id: string;
  weekday: number;
  start_time: string;
  end_time: string;
}

export type VisitSlotInput = {
  weekday: number;
  start_time: string;
  end_time: string;
};

export interface StayProperty {
  id: string;
  title: string;
  slug?: string;
  description?: string;
  location_text?: string;
  min_price_paise?: number;
  min_stay_nights?: number;
  price_period?: string;
  room_style?: string;
  tenant_preference?: string;
  listing_status?: "DRAFT" | "LIVE" | "PAUSED" | "ARCHIVED" | string;
  moderation_status?: "APPROVED" | "PENDING" | "REJECTED" | "REMOVED" | string;
  moderation_reason?: string;
  image_urls?: string[];
  media?: StayPropertyMedia[];
  units?: StayUnit[];
  managed_floors?: string[];
  variant?: StayTaxonomyVariant;
  house_rules?: string;
  structured_fields?: Record<string, unknown>;
  visits_enabled?: boolean;
  contact_consent_at?: string | null;
  visit_slots?: VisitSlotRow[];
  visit_blocked_dates?: string[];
  reviews?: { rating?: number }[];
  created_at?: string;
}

export interface HostStaySummary {
  total_properties: number;
  total_rooms: number;
  available_rooms: number;
  booked_rooms: number;
  review_count: number;
  average_rating?: number | null;
  new_enquiries: number;
  pending_visits: number;
}

export interface StayEnquiry {
  id: string;
  check_in: string;
  check_out?: string;
  length?: number;
  stay_length?: number;
  nights?: number;
  price_period?: string;
  guest_count?: number;
  adult_count?: number;
  child_count?: number;
  message?: string;
  status: "SUBMITTED" | "RESPONDED" | "DECLINED" | "CANCELLED" | "CONFIRMED" | string;
  property?: StayProperty;
  property_title?: string;
  property_slug?: string;
  unit?: StayUnit;
  unit_name?: string;
  total_quote_paise?: number;
  customer_name?: string;
  customer_phone?: string;
  host_response?: string;
  responded_at?: string;
  reviews?: { rating?: number }[];
  created_at?: string;
}

export interface PartnerStayVisit {
  id: string;
  visit_date: string;
  status: "REQUESTED" | "ACCEPTED" | "DECLINED" | "CANCELLED" | string;
  property?: StayProperty;
  property_title?: string;
  property_slug?: string;
  unit_name?: string;
  customer_name?: string;
  customer_phone?: string;
  message?: string;
  slot_label?: string;
  start_time?: string;
  end_time?: string;
  reason?: string;
  reason_text?: string;
  decline_reason?: string;
  decline_note?: string;
  note?: string;
}

export interface StayReservation {
  id: string;
  property?: string;
  property_title?: string;
  unit?: string;
  unit_name?: string;
  customer?: string;
  customer_name?: string;
  customer_phone?: string;
  status: string;
  check_in: string;
  check_out: string;
  guest_count?: number;
  adult_count?: number;
  child_count?: number;
  nights?: number;
  total_paise?: number;
  checked_in_at?: string | null;
  checked_out_at?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  reviews?: { rating?: number }[];
  created_at?: string;
}

export type StayReservationAction = "check_in" | "check_out" | "no_show" | "cancel";

const RESERVATION_STATUS_KEYS: Record<string, string> = {
  HELD: "held",
  PAYMENT_PENDING: "paymentPending",
  CONFIRMED: "confirmed",
  CHECKED_IN: "checkedIn",
  CHECKED_OUT: "checkedOut",
  CANCELLED: "cancelled",
  NO_SHOW: "noShow",
};

export function stayReservationStatusLabel(status: string | undefined, t: (key: string) => string): string {
  if (!status) return t("stays.status.unknown");
  const key = RESERVATION_STATUS_KEYS[status];
  return key ? t(`stays.reservationStatus.${key}`) : status;
}

export function stayReservationTone(
  status: string | undefined,
): "success" | "neutral" | "danger" {
  if (status === "CANCELLED" || status === "NO_SHOW") return "danger";
  if (status === "CONFIRMED" || status === "CHECKED_IN" || status === "CHECKED_OUT") {
    return "success";
  }
  return "neutral";
}

export const STAY_SECTIONS = [
  { id: "properties", label: "Properties", href: "/stays" },
  { id: "enquiries", label: "Enquiries", href: "/stays/enquiries" },
  { id: "visits", label: "Visits", href: "/stays/visits" },
  { id: "bookings", label: "Bookings", href: "/stays/bookings" },
] as const;
export type StaySectionId = (typeof STAY_SECTIONS)[number]["id"];

export type StayPropertyAction = "publish" | "pause" | "resume" | "archive" | "restore" | "share-contact";

export function formatPaise(paise?: number | null): string {
  if (paise == null) return "₹0";
  return `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
}

export function stayLengthLabel(length: number, period: string = "MONTH"): string {
  const unit = period === "NIGHT" ? "night" : "month";
  return `${length} ${unit}${length === 1 ? "" : "s"}`;
}

export function ratePeriodSuffix(pricePeriod: string | undefined): string {
  return pricePeriod === "NIGHT" ? "/ night" : "/ month";
}

export function stayListingStatus(
  property: Pick<StayProperty, "moderation_status" | "listing_status">,
  t: (key: string) => string,
): {
  label: string;
  tone: "neutral" | "success" | "warning" | "danger";
} {
  if (property.listing_status === "ARCHIVED") return { label: t("stays.status.archived"), tone: "neutral" };
  switch (property.moderation_status) {
    case "APPROVED":
      return property.listing_status === "PAUSED"
        ? { label: t("stays.status.paused"), tone: "neutral" }
        : { label: t("stays.status.live"), tone: "success" };
    case "PENDING":
      return { label: t("stays.status.pending"), tone: "warning" };
    case "REJECTED":
      return { label: t("stays.status.rejected"), tone: "danger" };
    case "REMOVED":
      return { label: t("stays.status.removed"), tone: "danger" };
    default:
      return { label: t("stays.status.draft"), tone: "neutral" };
  }
}

export function getStayListingStatusBadge(status?: string): {
  label: string;
  tone: "success" | "warning" | "neutral" | "danger";
} {
  switch ((status ?? "").toUpperCase()) {
    case "LIVE":
    case "ACTIVE":
      return { label: "Live / Listed", tone: "success" };
    case "PAUSED":
      return { label: "Paused", tone: "warning" };
    case "ARCHIVED":
      return { label: "Archived", tone: "neutral" };
    default:
      return { label: status ?? "Draft", tone: "neutral" };
  }
}

export function getEnquiryStatusBadge(status?: string): {
  label: string;
  tone: "brand" | "success" | "danger" | "neutral";
} {
  switch ((status ?? "").toUpperCase()) {
    case "SUBMITTED":
    case "OPEN":
      return { label: "To call", tone: "brand" };
    case "RESPONDED":
      return { label: "Responded", tone: "success" };
    case "CONFIRMED":
      return { label: "Booked", tone: "success" };
    case "DECLINED":
    case "CLOSED":
      return { label: "Closed", tone: "neutral" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "danger" };
    default:
      return { label: status ?? "Enquiry", tone: "neutral" };
  }
}

export function getVisitStatusBadge(status?: string): {
  label: string;
  tone: "brand" | "success" | "danger" | "neutral";
} {
  switch ((status ?? "").toUpperCase()) {
    case "REQUESTED":
      return { label: "To answer", tone: "brand" };
    case "ACCEPTED":
      return { label: "Accepted", tone: "success" };
    case "DECLINED":
      return { label: "Declined", tone: "danger" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "neutral" };
    default:
      return { label: status ?? "Visit", tone: "neutral" };
  }
}

export const VISIT_DECLINE_REASONS = [
  { value: "ROOM_UNAVAILABLE", label: "Room unavailable" },
  { value: "DATE_MISMATCH", label: "Date doesn't match" },
  { value: "ALREADY_OCCUPIED", label: "Already occupied" },
  { value: "OTHER", label: "Other" },
] as const;

export type VisitDeclineReason = (typeof VISIT_DECLINE_REASONS)[number]["value"];

export const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export function formatClock(value?: string | null): string {
  if (!value) return "";
  const [h = "0", m = "0"] = value.split(":");
  const hour = Number(h);
  const minute = Number(m);
  const display = hour % 12 || 12;
  const suffix = hour < 12 ? "AM" : "PM";
  return minute ? `${display}:${String(minute).padStart(2, "0")} ${suffix}` : `${display} ${suffix}`;
}

export function clockText(value: string): string {
  if (!value) return "Set time";
  const [h = 10, m = 0] = value.split(":").map(Number);
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

export function clockWindow(start?: string | null, end?: string | null): string {
  return `${formatClock(start)} – ${formatClock(end)}`;
}

export function dayLabel(isoDate: string): string {
  if (!isoDate) return "";
  const parts = isoDate.split("-");
  if (parts.length === 3) {
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  }
  return isoDate;
}

export function byRoomNumber(a: StayRoom, b: StayRoom): number {
  return a.number.localeCompare(b.number, undefined, { numeric: true });
}

// Room type prices, ported from frontend/apps/partner/features/stays/queries.ts.
export const PRICE_PERIODS = ["MONTH", "NIGHT", "WEEK", "DAY", "HOUR"] as const;
export type PricePeriod = (typeof PRICE_PERIODS)[number];
export type UnitPrice = { period: PricePeriod; amount_paise: number };

/** The order guests' "from" price prefers a period in; the server's starting price uses it too. */
const STARTING_PERIOD_ORDER: readonly PricePeriod[] = ["MONTH", "WEEK", "NIGHT", "DAY", "HOUR"];

/**
 * A room type's prices exactly as the host entered them, headline first. A room type saved
 * before per-period prices has one price, quoted per the property's own period.
 */
export function unitPrices(unit: Pick<StayUnit, "nightly_rate_paise">, propertyPeriod: string | null | undefined): UnitPrice[] {
  const stored = (unit as { prices?: UnitPrice[] }).prices;
  if (Array.isArray(stored) && stored.length > 0) {
    return stored.filter(
      (price) => (PRICE_PERIODS as readonly string[]).includes(price.period) && price.amount_paise > 0,
    );
  }
  return [{ period: propertyPeriod === "NIGHT" ? "NIGHT" : "MONTH", amount_paise: unit.nightly_rate_paise }];
}

/** "From ₹6,500 per month": the lowest price in the first period any active room type offers. */
export function startingPrice(property: StayProperty): UnitPrice | null {
  const prices = (property.units ?? [])
    .filter((unit) => unit.is_active !== false)
    .flatMap((unit) => unitPrices(unit, property.price_period));
  for (const period of STARTING_PERIOD_ORDER) {
    const inPeriod = prices.filter((price) => price.period === period);
    if (inPeriod.length) {
      return inPeriod.reduce((lowest, price) => (price.amount_paise < lowest.amount_paise ? price : lowest));
    }
  }
  return null;
}

export type PriceBasis = "PER_BED" | "PER_ROOM";
type UnitPricingExtras = { price_basis?: string; deposit_paise?: number | null; custom_features?: unknown };

export function unitPriceBasis(unit: object): PriceBasis {
  return (unit as UnitPricingExtras).price_basis === "PER_BED" ? "PER_BED" : "PER_ROOM";
}

export function unitDeposit(unit: object): number {
  return (unit as UnitPricingExtras).deposit_paise ?? 0;
}

export function unitCustomFeatures(unit: object): string[] {
  const features = (unit as UnitPricingExtras).custom_features;
  return Array.isArray(features) ? features.filter((feature) => typeof feature === "string") : [];
}

/** The typed rupees as paise, or null when it is not a price. */
export function rupeesToPaise(input: string): number | null {
  const trimmed = input.trim().replace(/,/g, "").replace(/^₹\s*/u, "");
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const rupees = Number(trimmed);
  return Number.isFinite(rupees) && rupees > 0 ? Math.round(rupees * 100) : null;
}

export function paiseToRupeeInput(paise: number): string {
  return (paise / 100).toString();
}
