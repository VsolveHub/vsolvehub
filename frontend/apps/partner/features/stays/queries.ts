import { request, type Schemas } from "@vsolve/api-client";
import type { Page } from "@vsolve/query";
import type { useT } from "@vsolve/ui";

import { getApiClient } from "@/lib/api/browser";

export type StayProperty = Schemas["PartnerProperty"];
export type StayEnquiry = Schemas["PartnerStayEnquiry"];
export type PartnerCapability = Schemas["PartnerCapability"];
export type StayUnit = Schemas["PartnerUnit"];
export type CreateUnitRequest = Schemas["CreateUnitRequest"];
export type PatchedUpdateUnitRequest = Schemas["PatchedUpdateUnitRequest"];
export type PatchedUpdatePropertyRequest = Schemas["PatchedUpdatePropertyRequest"];
export type StayRoom = Schemas["Room"];
export type HostStaySummary = Schemas["HostStaySummary"];
export type PartnerStayVisit = Schemas["PartnerStayVisit"];
export type StayVisitSlot = Schemas["StayVisitSlot"];

export type StayTaxonomyVariant = {
  id: string;
  name: string;
  code: string;
  /** Questions asked once per property. */
  property_schema: Record<string, unknown>;
  /** Questions asked per room, such as AC or bathroom. */
  room_schema: Record<string, unknown>;
  /** Room names this category suggests; the host may type any name. */
  room_name_suggestions: string[];
  booking_mode: string;
  /** "NIGHT" or "MONTH": what room rates for this type are quoted per. */
  price_period: string;
  /** Amenity checkboxes for this type; the category's own questions are left out. */
  amenity_options?: { key: string; label: string }[];
};

/** One choice per property type: the taxonomy flattened, since each type has one variant. */
export type StayPropertyType = {
  variant: StayTaxonomyVariant;
  label: string;
  group: string;
};

export function stayPropertyTypes(taxonomy: readonly StayTaxonomySubcategory[]): StayPropertyType[] {
  const types: StayPropertyType[] = [];
  for (const sub of taxonomy) {
    const variants = sub.services.flatMap((service) =>
      service.variants.map((variant) => ({ service, variant })),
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

export type StayTaxonomyService = {
  id: string;
  name: string;
  slug: string;
  variants: StayTaxonomyVariant[];
};

export type StayTaxonomySubcategory = {
  id: string;
  name: string;
  slug: string;
  services: StayTaxonomyService[];
};

export type StayPhotoUpload = {
  upload_id: string;
  url: string;
  original_name: string;
};

export type StayReservation = Schemas["StayReservation"] & { status: NonNullable<Schemas["StayReservation"]["status"]> };
export type StaySpace = Schemas["StaySpace"];
export type StayBooking = Schemas["StayBooking"];
export type StayBookingAction = "extend" | "set_move_out" | "complete" | "cancel" | "no_show";
export type BookingBody = {
  room_id: string | null;
  bed: number | null;
  check_in: string | null;
  check_out: string | null;
};

export async function fetchPartnerDefaultLocation(): Promise<string> {
  try {
    const data = await request(() => getApiClient().GET("/api/v1/partner/me/"));
    return (data.default_location_text ?? "").trim();
  } catch {
    return "";
  }
}

export async function fetchStayTaxonomy(): Promise<StayTaxonomySubcategory[]> {
  const data = await request(() => getApiClient().GET("/api/v1/stays/taxonomy"));
  return Array.isArray(data) ? (data as StayTaxonomySubcategory[]) : [];
}

export async function fetchPartnerStayProperties(): Promise<StayProperty[]> {
  const data = await request(() => getApiClient().GET("/api/v1/partner/stays/properties"));
  return Array.isArray(data) ? data : [];
}

export async function fetchStaySpaces(propertyId: string): Promise<StaySpace[]> {
  const data = await request(() => getApiClient().GET("/api/v1/stays/properties/{property_id}/spaces", {
    params: { path: { property_id: propertyId } },
  }));
  return Array.isArray(data) ? data : [];
}

export async function fetchPartnerStayEnquiries(): Promise<StayEnquiry[]> {
  const data = await request(() => getApiClient().GET("/api/v1/partner/stays/enquiries"));
  return Array.isArray(data) ? data : [];
}

/** `statuses` may name several, comma-separated; the server keeps rows in any of them. */
export function fetchPartnerStayEnquiriesPage(cursor?: string, statuses?: string) {
  return request(() =>
    getApiClient().GET("/api/v1/partner/stays/enquiries", {
      params: { query: { cursor, status: statuses } },
    }),
  );
}

export async function uploadPartnerStayPhoto(file: File): Promise<StayPhotoUpload> {
  const data = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/photos", {
      body: { file },
      bodySerializer(body) {
        const form = new FormData();
        const blob = body && typeof body === "object" && "file" in body ? (body as { file?: Blob }).file : undefined;
        if (blob) form.append("file", blob, file.name);
        return form;
      },
    }),
  );
  return data as StayPhotoUpload;
}

export async function createPartnerStayProperty(input: {
  total_floors?: number;
  variant_id: string;
  title: string;
  description: string;
  location_text: string;
  nightly_rate_paise?: number;
  unit_name?: string;
  sharing_count?: number;
  min_stay_nights?: number;
  structured_fields?: Record<string, unknown>;
  cancellation_policy_text?: string;
  house_rules?: string;
  image_urls: string[];
  /** The host's own amenities, beside the checklist (proposal 0032). */
  custom_amenities?: string[];
  /** The host's map pin. Guests only ever see it rounded to an area. */
  pin?: { latitude: string; longitude: string } | null;
}): Promise<StayProperty> {
  const body = {
    total_floors: input.total_floors,
    variant_id: input.variant_id,
    title: input.title,
    description: input.description,
    location_text: input.location_text,
    unit_name: "",
    sharing_count: 1,
    structured_fields: input.structured_fields ?? {},
    cancellation_policy_text: input.cancellation_policy_text ?? "",
    house_rules: input.house_rules ?? "",
    image_urls: input.image_urls,
    min_stay_nights: input.min_stay_nights ?? 1,
    ...(input.pin ? { latitude: input.pin.latitude, longitude: input.pin.longitude } : {}),
    ...(input.custom_amenities?.length ? { custom_amenities: input.custom_amenities } : {}),
  } as Schemas["CreatePropertyRequest"];
  // Property-first: only attach a unit when an explicit rate is provided.
  if (input.nightly_rate_paise != null) {
    body.nightly_rate_paise = input.nightly_rate_paise;
    body.sharing_count = input.sharing_count ?? 1;
    body.unit_name = input.unit_name ?? "Standard room";
  }
  const data = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/properties", { body }),
  );
  return data as StayProperty;
}

export async function updatePartnerStayProperty(
  propertyId: string,
  input: PatchedUpdatePropertyRequest & { custom_amenities?: string[] },
): Promise<StayProperty> {
  const data = await request(() =>
    getApiClient().PATCH("/api/v1/partner/stays/properties/{property_id}", {
      params: { path: { property_id: propertyId } },
      body: input as PatchedUpdatePropertyRequest,
    }),
  );
  return data as StayProperty;
}

export async function listPartnerStayUnits(propertyId: string): Promise<StayUnit[]> {
  const data = await request(() =>
    getApiClient().GET("/api/v1/partner/stays/properties/{property_id}/units", {
      params: { path: { property_id: propertyId } },
    }),
  );
  return Array.isArray(data) ? data : [];
}

/**
 * Create a room type with no rooms. Its rooms are added afterwards with `addPartnerStayRooms`:
 * since proposal 0032 the server refuses rooms here, so `quantity` is always 0.
 */
export async function createPartnerStayUnit(
  propertyId: string,
  input: UnitPricing & {
    name: string;
    nightly_rate_paise: number;
    sharing_count?: number;
    max_guests?: number;
    attributes?: Record<string, unknown>;
    is_active?: boolean;
    /** Photos of this room type, already uploaded with `uploadPartnerStayPhoto`. */
    image_urls?: string[];
    room_type_id?: string;
    configuration_name?: string;
  },
): Promise<StayUnit> {
  const data = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/properties/{property_id}/units", {
      params: { path: { property_id: propertyId } },
      body: {
        name: input.name,
        nightly_rate_paise: input.nightly_rate_paise,
        sharing_count: input.sharing_count ?? 1,
        quantity: 0,
        max_guests: input.max_guests,
        attributes: input.attributes ?? {},
        is_active: input.is_active ?? true,
        image_urls: input.image_urls ?? [],
        room_type_id: input.room_type_id,
        configuration_name: input.configuration_name,
        ...pricingBody(input),
      } as CreateUnitRequest,
    }),
  );
  return data as StayUnit;
}

/** Only the pricing fields that were given, so an edit never clears what it did not touch. */
function pricingBody(input: UnitPricing): UnitPricing {
  return {
    ...(input.prices ? { prices: input.prices } : {}),
    ...(input.price_basis ? { price_basis: input.price_basis } : {}),
    ...(input.deposit_paise !== undefined ? { deposit_paise: input.deposit_paise } : {}),
    ...(input.custom_features ? { custom_features: input.custom_features } : {}),
  };
}

export async function updatePartnerStayUnit(
  unitId: string,
  input: PatchedUpdateUnitRequest & UnitPricing,
): Promise<StayUnit> {
  const data = await request(() =>
    getApiClient().PATCH("/api/v1/partner/stays/units/{unit_id}", {
      params: { path: { unit_id: unitId } },
      body: input as PatchedUpdateUnitRequest,
    }),
  );
  return data as StayUnit;
}

export type StayPropertyAction =
  | "publish"
  | "pause"
  | "resume"
  | "archive"
  | "restore"
  | "share-contact";

export async function partnerStayPropertyAction(
  propertyId: string,
  action: StayPropertyAction,
): Promise<StayProperty> {
  const data = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/properties/{property_id}/{action}", {
      params: { path: { property_id: propertyId, action } },
    }),
  );
  return data as StayProperty;
}

export async function respondPartnerStayEnquiry(
  enquiryId: string,
  response: string,
  decline = false,
): Promise<StayEnquiry> {
  const data = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/enquiries/{enquiry_id}/respond", {
      params: { path: { enquiry_id: enquiryId } },
      body: { response, decline },
    }),
  );
  return data as StayEnquiry;
}

/**
 * The host spoke to the guest and the stay is agreed: the room (and bed) they take, for the
 * move-in to move-out dates. An empty move-out on a monthly stay is open-ended.
 */
export async function confirmPartnerStayEnquiry(
  enquiryId: string,
  booking: BookingBody,
): Promise<StayEnquiry> {
  const data = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/enquiries/{enquiry_id}/confirm", {
      params: { path: { enquiry_id: enquiryId } },
      body: { ...booking, open_ended: booking.check_out === null },
    }),
  );
  return data as StayEnquiry;
}

/** The host's bookings: `current` (booked, upcoming and ongoing) or `past`. */
export function fetchPartnerStayBookingsPage(cursor?: string, tab: "current" | "past" | "all" = "current") {
  return request(() =>
    getApiClient().GET("/api/v1/partner/stays/bookings", { params: { query: { cursor, tab } } }),
  );
}

/** A walk-in, phone or other offline guest. No account needed; payment stays with the host. */
export function createPartnerManualBooking(input: {
  property_id: string;
  guest_name: string;
  guest_phone: string;
  note?: string;
} & BookingBody): Promise<StayBooking> {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/bookings", {
      body: {
        ...input,
        room_id: input.room_id ?? "",
        check_in: input.check_in ?? "",
        note: input.note ?? "",
      },
    }),
  );
}

export function partnerStayBookingAction(
  bookingId: string,
  action: StayBookingAction,
  checkOut?: string | null,
): Promise<StayBooking> {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/bookings/{booking_id}/{action}", {
      params: { path: { booking_id: bookingId, action: action.replace(/_/g, "-") } },
      body: { check_out: checkOut ?? null },
    }),
  );
}

/** "3 months", "1 night" — how long the guest asked to stay. */
export function stayLengthLabel(
  length: number,
  period: string | undefined | null,
  t: ReturnType<typeof useT>,
): string {
  return period === "NIGHT"
    ? t("stays.length.nights", { count: length })
    : t("stays.length.months", { count: length });
}

/** "₹9,000 / month". */
export function ratePeriodSuffix(
  period: string | undefined | null,
  t: ReturnType<typeof useT>,
): string {
  return period === "NIGHT" ? t("stays.rate.perNight") : t("stays.rate.perMonth");
}

// --- room type prices (proposal 0032) -------------------------------------------------------

/** The periods a host can price a room type by, most used first: the dropdown's order. */
export const PRICE_PERIODS = ["MONTH", "NIGHT", "WEEK", "DAY", "HOUR"] as const;
export type PricePeriod = (typeof PRICE_PERIODS)[number];
export type UnitPrice = { period: PricePeriod; amount_paise: number };
export type PriceBasis = "PER_BED" | "PER_ROOM";

/** The fields proposal 0032 adds to a room type, read safely until every unit carries them. */
type UnitPricing = {
  prices?: UnitPrice[];
  price_basis?: PriceBasis;
  deposit_paise?: number;
  custom_features?: string[];
};

function isPricePeriod(value: unknown): value is PricePeriod {
  return typeof value === "string" && (PRICE_PERIODS as readonly string[]).includes(value);
}

/**
 * A room type's prices exactly as the host entered them, headline first. A room type saved
 * before per-period prices has one price, quoted per the property's own period.
 */
export function unitPrices(unit: StayUnit, propertyPeriod: string | null | undefined): UnitPrice[] {
  const stored = (unit as StayUnit & UnitPricing).prices;
  if (Array.isArray(stored) && stored.length > 0) {
    return stored.filter((price) => isPricePeriod(price.period) && price.amount_paise > 0);
  }
  return [{ period: propertyPeriod === "NIGHT" ? "NIGHT" : "MONTH", amount_paise: unit.nightly_rate_paise }];
}

export function unitPriceBasis(unit: StayUnit): PriceBasis {
  return (unit as StayUnit & UnitPricing).price_basis === "PER_BED" ? "PER_BED" : "PER_ROOM";
}

export function unitDeposit(unit: StayUnit): number {
  return (unit as StayUnit & UnitPricing).deposit_paise ?? 0;
}

export function unitCustomFeatures(unit: StayUnit): string[] {
  const features = (unit as StayUnit & UnitPricing).custom_features;
  return Array.isArray(features) ? features.filter((feature) => typeof feature === "string") : [];
}

/** "per month", "per night"… — the catalogue key for one period. */
export function periodKey(period: PricePeriod): string {
  return `stays.price.per.${period}`;
}

/** "month", "night"… — the bare word, for cards that print "/ {period}" themselves. */
export function periodUnitKey(period: PricePeriod): string {
  return `stays.price.unit.${period}`;
}

/** The order guests' "from" price prefers a period in; the server's starting price uses it too. */
const STARTING_PERIOD_ORDER: readonly PricePeriod[] = ["MONTH", "WEEK", "NIGHT", "DAY", "HOUR"];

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

/** The property's own amenities typed by the host, beside the fixed checklist. */
export function propertyCustomAmenities(property: StayProperty): string[] {
  const list = (property as StayProperty & { custom_amenities?: string[] }).custom_amenities;
  return Array.isArray(list) ? list.filter((item) => typeof item === "string") : [];
}

/** True when publishing this property now goes to Operations for its one first-listing check. */
export function reviewOnPublish(property: StayProperty): boolean {
  return (property as StayProperty & { review_on_publish?: boolean }).review_on_publish === true;
}

export async function cancelPartnerStayEnquiry(enquiryId: string): Promise<StayEnquiry> {
  const data = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/enquiries/{enquiry_id}/cancel", {
      params: { path: { enquiry_id: enquiryId } },
    }),
  );
  return data as StayEnquiry;
}

export async function fetchPartnerStayReservations(): Promise<StayReservation[]> {
  const data = await request(() => getApiClient().GET("/api/v1/partner/stays/reservations"));
  return Array.isArray(data) ? (data as StayReservation[]) : [];
}

/** `statuses` may name several, comma-separated; the server keeps rows in any of them. */
export async function fetchPartnerStayReservationsPage(
  cursor?: string,
  statuses?: string,
): Promise<Page<StayReservation>> {
  const page = await request(() =>
    getApiClient().GET("/api/v1/partner/stays/reservations", {
      params: { query: { cursor, status: statuses } },
    }),
  );
  // The schema marks `status` optional only because the serializer gives it a default for
  // writes; every response carries it, which is what the local type records.
  return { ...page, results: page.results as StayReservation[] };
}

export type StayReservationAction = "check_in" | "check_out" | "no_show" | "cancel";

export async function partnerStayReservationAction(
  reservationId: string,
  action: StayReservationAction,
  reason = "",
  depositReturnPaise?: number,
  depositDeductionReason = "",
): Promise<StayReservation> {
  const data = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/reservations/{reservation_id}/{action}", {
      params: { path: { reservation_id: reservationId, action } },
      body: {
        reason,
        deposit_deduction_reason: depositDeductionReason,
        ...(depositReturnPaise !== undefined
          ? {
              deposit_return_paise: depositReturnPaise,
              deposit_deduction_reason: depositDeductionReason,
            }
          : {}),
      },
    }),
  );
  return data as StayReservation;
}

/** Where a property stands, in the words a host reads. */
export function stayListingStatus(
  property: Pick<StayProperty, "moderation_status" | "listing_status">,
  t: ReturnType<typeof useT>,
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

export function stayVariantChoices(
  capabilities: readonly PartnerCapability[] | undefined,
): Array<{ id: string; name: string }> {
  if (!capabilities) return [];
  return capabilities
    .filter((cap) => cap.workspace_key === "A9_STAY" && cap.status === "APPROVED")
    .map((cap) => ({ id: cap.variant_id, name: cap.variant_name }));
}

export async function addPartnerStayPropertyMedia(
  propertyId: string,
  payload: { url: string; caption?: string; display_order?: number },
) {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/properties/{property_id}/media", {
      params: { path: { property_id: propertyId } },
      body: {
        url: payload.url,
        caption: payload.caption ?? "",
        display_order: payload.display_order ?? 0,
      },
    }),
  );
}

export async function deletePartnerStayPropertyMedia(
  propertyId: string,
  mediaId: string,
) {
  return request(() =>
    getApiClient().DELETE(
      "/api/v1/partner/stays/properties/{property_id}/media/{media_id}",
      {
        params: { path: { property_id: propertyId, media_id: mediaId } },
      },
    ),
  );
}


// --- dashboard summary ----------------------------------------------------------------------

export async function fetchPartnerStaySummary(): Promise<HostStaySummary> {
  return request(() => getApiClient().GET("/api/v1/partner/stays/summary"));
}

// --- numbered rooms -------------------------------------------------------------------------

/**
 * Add one numbered room. It shares an existing look's photos (`look_id`), or starts a new look
 * with its own name and photos (`new_look`), which guests see as its own card. The endpoint
 * takes a list since proposal 0032, so this sends a list of one.
 */
export async function addPartnerStayRoom(
  unitId: string,
  input: {
    number: string;
    floor?: string;
    available?: boolean;
    look_id?: string;
    new_look?: { name: string; image_urls: string[] };
  },
): Promise<StayRoom> {
  const rooms = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/units/{unit_id}/rooms", {
      params: { path: { unit_id: unitId } },
      body: {
        numbers: [input.number],
        floor: input.floor ?? "",
        available: input.available ?? true,
        ...(input.new_look ? { new_look: input.new_look } : { look_id: input.look_id ?? null }),
      },
    }),
  );
  return rooms[0]!;
}

/**
 * Several numbered rooms on one floor of one room type, all or none (proposal 0032). They
 * share one look's photos: `look_id`, or the room type's first look when it is left out.
 */
export async function addPartnerStayRooms(
  unitId: string,
  input: { floor: string; numbers: string[]; look_id?: string },
): Promise<StayRoom[]> {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/units/{unit_id}/rooms/bulk", {
      params: { path: { unit_id: unitId } },
      body: {
        floor: input.floor,
        numbers: input.numbers,
        available: true,
        ...(input.look_id ? { look_id: input.look_id } : {}),
      },
    }),
  );
}

/** `look_id` moves the room to another look of its type; `unit_id` to another configuration of it. */
export async function updatePartnerStayRoom(
  roomId: string,
  input: { number?: string; available?: boolean; look_id?: string; floor?: string; unit_id?: string },
): Promise<StayRoom> {
  return request(() =>
    getApiClient().PATCH("/api/v1/partner/stays/rooms/{room_id}", {
      params: { path: { room_id: roomId } },
      body: input,
    }),
  );
}

export async function deletePartnerStayRoom(roomId: string): Promise<void> {
  await request(() =>
    getApiClient().DELETE("/api/v1/partner/stays/rooms/{room_id}", {
      params: { path: { room_id: roomId } },
    }),
  );
}

export async function setPartnerStayFloors(propertyId: string, floors: string[]): Promise<StayProperty> {
  return request(() => getApiClient().PUT("/api/v1/partner/stays/properties/{property_id}/floors", {
    params: { path: { property_id: propertyId } }, body: { floors },
  }));
}

/** `book` marks the room Booked; `release` makes a booked room available again. */
/**
 * `book`: after a visit (`visit_id`) or for an offline guest (name and mobile), for the dates.
 * `release`: the guest staying today moved out; their stay is completed.
 */
export async function partnerStayRoomAction(
  roomId: string,
  action: "book" | "release",
  input: {
    occupant_name?: string;
    guest_phone?: string;
    visit_id?: string | null;
    bed?: number | null;
    check_in?: string | null;
    check_out?: string | null;
  } = {},
): Promise<StayRoom> {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/rooms/{room_id}/{action}", {
      params: { path: { room_id: roomId, action } },
      body: {
        occupant_name: input.occupant_name ?? "",
        guest_phone: input.guest_phone ?? "",
        visit_id: input.visit_id ?? null,
        bed: input.bed ?? null,
        check_in: input.check_in ?? null,
        check_out: input.check_out ?? null,
        note: "",
      },
    }),
  );
}

// --- visiting hours and visits ----------------------------------------------------------------

export type VisitSlotInput = { weekday: number; start_time: string; end_time: string };

export async function setPartnerVisitingHours(
  propertyId: string,
  input: { visits_enabled: boolean; slots: VisitSlotInput[]; blocked_dates: string[] },
): Promise<StayProperty> {
  return request(() =>
    getApiClient().PUT("/api/v1/partner/stays/properties/{property_id}/visiting-hours", {
      params: { path: { property_id: propertyId } },
      body: input,
    }),
  );
}

export async function fetchPartnerStayVisits(): Promise<PartnerStayVisit[]> {
  const data = await request(() => getApiClient().GET("/api/v1/partner/stays/visits"));
  return Array.isArray(data) ? data : [];
}

/** `statuses` may name several, comma-separated; the server keeps rows in any of them. */
export function fetchPartnerStayVisitsPage(cursor?: string, statuses?: string) {
  return request(() =>
    getApiClient().GET("/api/v1/partner/stays/visits", {
      params: { query: { cursor, status: statuses } },
    }),
  );
}

export type VisitDeclineReason = "ROOM_UNAVAILABLE" | "DATE_MISMATCH" | "ALREADY_OCCUPIED" | "OTHER";

/** `labelKey` is a `stays.` catalogue key; resolve it with `t` at render time. */
export const VISIT_DECLINE_REASONS: ReadonlyArray<{ value: VisitDeclineReason; labelKey: string }> = [
  { value: "ROOM_UNAVAILABLE", labelKey: "stays.visitDecline.roomUnavailable" },
  { value: "DATE_MISMATCH", labelKey: "stays.visitDecline.dateMismatch" },
  { value: "ALREADY_OCCUPIED", labelKey: "stays.visitDecline.alreadyOccupied" },
  { value: "OTHER", labelKey: "stays.visitDecline.other" },
];

export async function partnerStayVisitAction(
  visitId: string,
  action: "accept" | "decline",
  input: { reason?: VisitDeclineReason | ""; note?: string } = {},
): Promise<PartnerStayVisit> {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/visits/{visit_id}/{action}", {
      params: { path: { visit_id: visitId, action } },
      body: { reason: input.reason ?? "", note: input.note ?? "" },
    }),
  );
}

export const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/** Catalogue keys for `WEEKDAY_NAMES`, same order (Monday first). */
export const WEEKDAY_NAME_KEYS = [
  "stays.weekday.monday",
  "stays.weekday.tuesday",
  "stays.weekday.wednesday",
  "stays.weekday.thursday",
  "stays.weekday.friday",
  "stays.weekday.saturday",
  "stays.weekday.sunday",
] as const;

/** "17:00:00" or "17:00" → "5 PM". */
export function formatClock(value: string | undefined | null): string {
  if (!value) return "";
  const [h = "0", m = "0"] = value.split(":");
  const hour = Number(h);
  const minute = Number(m);
  const display = hour % 12 || 12;
  const suffix = hour < 12 ? "AM" : "PM";
  return minute ? `${display}:${String(minute).padStart(2, "0")} ${suffix}` : `${display} ${suffix}`;
}

export function clockWindow(start?: string | null, end?: string | null): string {
  return `${formatClock(start)} – ${formatClock(end)}`;
}

/** "2026-10-12" → "Sat, 12 Oct", read as a local calendar day. */
export function dayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y!, m! - 1, d!, 12).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** Numbers sort as people read them: Room 2 before Room 10. */
export function byRoomNumber(a: { number: string }, b: { number: string }): number {
  return a.number.localeCompare(b.number, undefined, { numeric: true, sensitivity: "base" });
}

// --- room type photos -------------------------------------------------------------------------

export type StayUnitMedia = Schemas["UnitMedia"];

/** Most photos one room type can carry; the server enforces the same. */
export const MAX_ROOM_PHOTOS = 8;

export async function addPartnerStayUnitMedia(unitId: string, url: string): Promise<StayUnitMedia> {
  const data = await request(() =>
    getApiClient().POST("/api/v1/partner/stays/units/{unit_id}/media", {
      params: { path: { unit_id: unitId } },
      body: { url },
    }),
  );
  return data as StayUnitMedia;
}

export async function deletePartnerStayUnitMedia(unitId: string, mediaId: string): Promise<void> {
  await request(() =>
    getApiClient().DELETE("/api/v1/partner/stays/units/{unit_id}/media/{media_id}", {
      params: { path: { unit_id: unitId, media_id: mediaId } },
    }),
  );
}

// --- room looks -----------------------------------------------------------------------------

/** One look of a room type: a photo set some of its rooms share. Guests see one card each. */
export type StayLook = Schemas["RoomLook"];

export async function createPartnerStayLook(
  unitId: string,
  input: { name: string; image_urls?: string[] },
): Promise<StayLook> {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/units/{unit_id}/looks", {
      params: { path: { unit_id: unitId } },
      body: { name: input.name, image_urls: input.image_urls ?? [] },
    }),
  );
}

export async function renamePartnerStayLook(lookId: string, name: string): Promise<StayLook> {
  return request(() =>
    getApiClient().PATCH("/api/v1/partner/stays/looks/{look_id}", {
      params: { path: { look_id: lookId } },
      body: { name },
    }),
  );
}

export async function deletePartnerStayLook(lookId: string): Promise<void> {
  await request(() =>
    getApiClient().DELETE("/api/v1/partner/stays/looks/{look_id}", {
      params: { path: { look_id: lookId } },
    }),
  );
}

export async function addPartnerStayLookMedia(lookId: string, url: string): Promise<StayUnitMedia> {
  return request(() =>
    getApiClient().POST("/api/v1/partner/stays/looks/{look_id}/media", {
      params: { path: { look_id: lookId } },
      body: { url },
    }),
  );
}
