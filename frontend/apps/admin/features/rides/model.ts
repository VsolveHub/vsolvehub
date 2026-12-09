/** Plain words for the ride states, the filters, and what Operations may do (brief §5.4). */

/** `RETURNING` is a parcel going back to the pickup: still open, so Operations can still end it. */
export const OPEN_STATES = ["SEARCHING", "CAPTAIN_ASSIGNED", "CAPTAIN_ARRIVED", "IN_TRIP", "RETURNING"] as const;

export const STATE_LABEL: Record<string, string> = {
  BOOKED: "Booked",
  SEARCHING: "Searching",
  CAPTAIN_ASSIGNED: "Captain on the way",
  CAPTAIN_ARRIVED: "Captain at pickup",
  IN_TRIP: "In trip",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_CAPTAIN_FOUND: "No captain found",
  RETURNING: "Returning",
  RETURNED: "Returned",
};

export type StateTone = "info" | "success" | "warning" | "neutral";

export function stateTone(state: string): StateTone {
  if (isOpen(state) || state === "BOOKED") return "info";
  if (state === "COMPLETED") return "success";
  if (state === "NO_CAPTAIN_FOUND") return "warning";
  return "neutral";
}

/** A parcel that finished is "Delivered", where a ride is "Completed". */
export function stateLabel(state: string, kind: string = "RIDE"): string {
  if (kind === "PARCEL" && state === "COMPLETED") return "Delivered";
  return STATE_LABEL[state] ?? state;
}

export function isOpen(state: string): boolean {
  return (OPEN_STATES as readonly string[]).includes(state);
}

/**
 * Operations can close any open ride, even one in trip, and a trip booked for later (Taxi brief
 * §7); never a finished one (brief §5.4).
 */
export function canForceCancel(state: string): boolean {
  return isOpen(state) || state === "BOOKED";
}

/**
 * The list filters: each the comma-separated `?state=` the server takes. "Unpaid" is different: it
 * looks at every state for a parcel whose sender did not pay, for Operations to follow up (§7.1).
 */
export interface RideFilter {
  key: "live" | "booked" | "completed" | "cancelled" | "no-captain" | "unpaid";
  label: string;
  states: string;
  paymentStatus?: "UNPAID";
  /** Trips booked for later, still waiting or searching (Taxi brief §7). */
  booked?: true;
}

export const RIDE_FILTERS: readonly RideFilter[] = [
  { key: "live", label: "Live", states: OPEN_STATES.join(",") },
  { key: "booked", label: "Booked", states: "", booked: true },
  { key: "completed", label: "Completed", states: "COMPLETED" },
  { key: "cancelled", label: "Cancelled", states: "CANCELLED" },
  { key: "no-captain", label: "No captain", states: "NO_CAPTAIN_FOUND" },
  { key: "unpaid", label: "Unpaid", states: "", paymentStatus: "UNPAID" },
];

export type RideFilterKey = RideFilter["key"];

/** The Kind filter on the rides list (§7.1, Taxi brief §7). */
export const KIND_FILTERS = [
  { key: "all", label: "All", kind: "" },
  { key: "rides", label: "Rides", kind: "RIDE" },
  { key: "rentals", label: "Rental", kind: "RENTAL" },
  { key: "outstation", label: "Outstation", kind: "OUTSTATION" },
  { key: "parcels", label: "Pick up & Drop", kind: "PARCEL" },
] as const;

export type KindFilterKey = (typeof KIND_FILTERS)[number]["key"];

export const KIND_LABEL: Record<string, string> = {
  RIDE: "Ride",
  RENTAL: "Rental",
  OUTSTATION: "Outstation",
  PARCEL: "Pick up & Drop",
};

export function kindLabel(kind: string | undefined): string {
  return KIND_LABEL[kind ?? "RIDE"] ?? "Ride";
}

/** What Operations reads for a payment: a parcel can also be "Not paid", to follow up (D14). */
export function paymentText(status: string): string {
  if (status === "COLLECTED") return "Collected by captain";
  if (status === "UNPAID") return "Not paid: follow up";
  return "Due";
}

export const MODE_LABEL: Record<string, string> = { SEND: "Sending", RECEIVE: "Receiving" };
export const PAYER_LABEL: Record<string, string> = {
  SENDER: "Sender pays, at the pickup",
  RECEIVER: "Receiver pays, at the drop",
};
export const MEET_LABEL: Record<string, string> = { CURB: "Meet at curb", DOOR: "Meet at door" };

/** The most wrong delivery PINs allowed before it locks (D12). */
export const PIN_MAX_ATTEMPTS = 5;

/** The force-cancel reason the server accepts: required, at most 64 characters. */
export const CANCEL_REASON_MAX = 64;

export function cancelReasonError(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return "Say why you are cancelling.";
  if (trimmed.length > CANCEL_REASON_MAX) return `Keep it under ${CANCEL_REASON_MAX} characters.`;
  return null;
}

export const ACTOR_LABEL: Record<string, string> = {
  RIDER: "Rider",
  CAPTAIN: "Captain",
  OPERATIONS: "Operations",
  SYSTEM: "System",
};

export const OFFER_LABEL: Record<string, string> = {
  PENDING: "Waiting",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  EXPIRED: "No answer",
  WITHDRAWN: "Withdrawn",
};

/** "1.2 km" or "350 m". */
export function distanceText(metres: number): string {
  return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${metres} m`;
}

/** A Google Maps link for where an SOS was raised, or null when the phone sent no place. */
export function mapLink(latitude: string | null, longitude: string | null): string | null {
  if (latitude == null || longitude == null) return null;
  return `https://www.google.com/maps?q=${latitude},${longitude}`;
}

// --- rate cards and pass plans -------------------------------------------------------------

export type RateKey =
  | "base_fare_paise"
  | "included_distance_m"
  | "per_km_paise"
  | "per_minute_paise"
  | "minimum_fare_paise"
  | "free_waiting_minutes"
  | "waiting_per_minute_paise"
  | "rental_2h_paise"
  | "rental_4h_paise"
  | "rental_8h_paise"
  | "round_trip_per_km_paise"
  | "round_trip_min_km_per_day";

export type RateUnit = "rupees" | "metres" | "minutes" | "km";

export interface RateField {
  key: RateKey;
  label: string;
  unit: RateUnit;
  /** A rental package: empty means the card does not offer it. */
  optional?: boolean;
}

/** The seven numbers of a ride or parcel card, typed by Operations in rupees, metres and minutes. */
export const RATE_FIELDS: readonly RateField[] = [
  { key: "base_fare_paise", label: "Base fare (₹)", unit: "rupees" },
  { key: "included_distance_m", label: "Distance in base fare (m)", unit: "metres" },
  { key: "per_km_paise", label: "Per km after that (₹)", unit: "rupees" },
  { key: "per_minute_paise", label: "Per minute (₹)", unit: "rupees" },
  { key: "minimum_fare_paise", label: "Minimum fare (₹)", unit: "rupees" },
  { key: "free_waiting_minutes", label: "Free waiting (min)", unit: "minutes" },
  { key: "waiting_per_minute_paise", label: "Waiting per minute after that (₹)", unit: "rupees" },
];

const WAITING_FIELDS = RATE_FIELDS.filter(({ key }) => key === "free_waiting_minutes" || key === "waiting_per_minute_paise");

/** The boxes of each kind of card, as the server's `CARD_FIELDS_BY_KIND` (Taxi brief §4.1, §7.1). */
export const RATE_FIELDS_BY_KIND: Record<string, readonly RateField[]> = {
  RIDE: RATE_FIELDS,
  PARCEL: RATE_FIELDS,
  RENTAL: [
    { key: "rental_2h_paise", label: "2 h package (₹)", unit: "rupees", optional: true },
    { key: "rental_4h_paise", label: "4 h package (₹)", unit: "rupees", optional: true },
    { key: "rental_8h_paise", label: "8 h package (₹)", unit: "rupees", optional: true },
    { key: "per_km_paise", label: "Extra per km (₹)", unit: "rupees" },
    { key: "per_minute_paise", label: "Extra per minute (₹)", unit: "rupees" },
    ...WAITING_FIELDS,
  ],
  OUTSTATION: [
    { key: "per_km_paise", label: "One way per km (₹)", unit: "rupees" },
    { key: "minimum_fare_paise", label: "Minimum fare (₹)", unit: "rupees" },
    { key: "round_trip_per_km_paise", label: "Round trip per km (₹)", unit: "rupees" },
    { key: "round_trip_min_km_per_day", label: "Round trip minimum km a day", unit: "km" },
    ...WAITING_FIELDS,
  ],
};

export function rateFields(kind: string = "RIDE"): readonly RateField[] {
  return RATE_FIELDS_BY_KIND[kind] ?? RATE_FIELDS;
}

const ALL_RATE_FIELDS: readonly RateField[] = [
  ...new Map(Object.values(RATE_FIELDS_BY_KIND).flat().map((field) => [field.key, field])).values(),
];

export type RateForm = Record<RateKey, string>;
export type Rates = Partial<Record<RateKey, number>>;
/** A card as the server sends it: the fields a kind does not use are null. */
export type CardRates = Partial<Record<RateKey, number | null>>;

/** What the server stores (paise, metres, minutes, km) as the text in a form box. */
export function toInput(value: number, unit: RateUnit): string {
  return unit === "rupees" ? (value / 100).toString() : value.toString();
}

/** The box's text as what the server stores, or null when it is not a valid, non-negative number. */
export function fromInput(raw: string, unit: RateUnit): number | null {
  const text = raw.trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return null;
  if (unit === "rupees") return Math.round(value * 100);
  return Number.isInteger(value) ? value : null;
}

export function rateForm(card: CardRates | null): RateForm {
  return Object.fromEntries(
    ALL_RATE_FIELDS.map(({ key, unit }) => {
      const value = card?.[key];
      return [key, value == null ? "" : toInput(value, unit)];
    }),
  ) as RateForm;
}

/**
 * The kind's numbers read from the form, or the label of the first box that is wrong. An empty
 * rental package is left out (not offered); a rental needs at least one.
 */
export function readRates(form: RateForm, kind: string = "RIDE"): { rates: Rates } | { error: string } {
  const rates: Rates = {};
  for (const { key, label, unit, optional } of rateFields(kind)) {
    if (optional && !form[key].trim()) continue;
    const value = fromInput(form[key], unit);
    if (value === null) return { error: `Check “${label}”: a number, 0 or more${unit === "rupees" ? "" : ", whole"}.` };
    rates[key] = value;
  }
  if (kind === "RENTAL" && rateFields(kind).every(({ key, optional }) => !optional || rates[key] === undefined)) {
    return { error: "Set the price of at least one package." };
  }
  return { rates };
}

/** Only what changed, since an edit saves a new version (the server refuses an empty edit). */
export function changedRates(card: CardRates, rates: Rates): Rates {
  return Object.fromEntries(
    (Object.keys(rates) as RateKey[]).filter((key) => card[key] !== rates[key]).map((key) => [key, rates[key]]),
  );
}

/** One short line of a card's prices, in the kind's own words, for the list. */
export function fareText(card: CardRates & { kind?: string }): string {
  const money = (key: RateKey) => `₹${((card[key] ?? 0) / 100).toString()}`;
  const waiting = `${card.free_waiting_minutes ?? 0} min free, then ${money("waiting_per_minute_paise")}/min`;
  if (card.kind === "RENTAL") {
    const packages = ([2, 4, 8] as const)
      .filter((hours) => card[`rental_${hours}h_paise`] != null)
      .map((hours) => `${hours} h ${money(`rental_${hours}h_paise`)}`);
    return [...packages, `extra ${money("per_km_paise")}/km, ${money("per_minute_paise")}/min`, waiting].join(" · ");
  }
  if (card.kind === "OUTSTATION") {
    return [
      `one way ${money("per_km_paise")}/km, at least ${money("minimum_fare_paise")}`,
      `round trip ${money("round_trip_per_km_paise")}/km, ${card.round_trip_min_km_per_day ?? 0} km a day`,
      waiting,
    ].join(" · ");
  }
  return [
    `${money("base_fare_paise")} for ${distanceText(card.included_distance_m ?? 0)}`,
    `${money("per_km_paise")}/km, ${money("per_minute_paise")}/min`,
    `at least ${money("minimum_fare_paise")}`,
    waiting,
  ].join(" · ");
}

/** The areas Operations can add a card for: those that already have one (areas come from the seed in V1). */
export function areasOf(cards: readonly { service_area_id: string; service_area_name: string }[]) {
  const seen = new Map<string, string>();
  for (const card of cards) seen.set(card.service_area_id, card.service_area_name);
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The server's vehicle codes: a cab is `CAB` (it was typed `CAR` here, which the server refuses). */
export const VEHICLE_TYPES = [
  { code: "BIKE", label: "Bike" },
  { code: "AUTO", label: "Auto" },
  { code: "CAB", label: "Cab" },
  { code: "EV_CAB", label: "EV Cab" },
  { code: "PREMIUM", label: "Premium" },
  { code: "SUV", label: "SUV" },
  { code: "INNOVA", label: "Innova" },
  { code: "TEMPO", label: "Tempo Traveller" },
] as const;

/** What a card is for (§7.3, Taxi brief §7.1). */
export const RATE_KINDS = [
  { code: "RIDE", label: "Ride" },
  { code: "RENTAL", label: "Rental" },
  { code: "OUTSTATION", label: "Outstation" },
  { code: "PARCEL", label: "Pick up & Drop" },
] as const;

/** A parcel card exists only for these (D2): there are no cab parcels. */
export const PARCEL_VEHICLES = ["BIKE", "AUTO"] as const;

/**
 * The vehicles each kind of card may be for, as the server's `KIND_VEHICLE_TYPES` (Taxi brief D3).
 * Only to narrow the form: the server refuses any other pair with `vehicle_not_allowed_for_kind`.
 */
export const KIND_VEHICLES: Record<string, readonly string[]> = {
  RIDE: ["BIKE", "AUTO", "CAB", "EV_CAB", "PREMIUM", "SUV", "INNOVA"],
  PARCEL: PARCEL_VEHICLES,
  RENTAL: ["CAB", "EV_CAB", "PREMIUM", "SUV", "INNOVA", "TEMPO"],
  OUTSTATION: ["CAB", "PREMIUM", "SUV", "INNOVA", "TEMPO"],
};

/** "Cab rental", "SUV outstation", "Bike ride", "Pick up & Drop · Bike": a ride's title. */
export function tripTitle(kind: string, vehicle: string): string {
  const name = VEHICLE_TYPES.find((type) => type.code === vehicle)?.label ?? vehicle;
  if (kind === "PARCEL") return `Pick up & Drop · ${name}`;
  if (kind === "RENTAL") return `${name} rental`;
  if (kind === "OUTSTATION") return `${name} outstation`;
  return `${name} ride`;
}

/** The application states in which Operations may still change a captain's vehicle type (D4). */
export const VEHICLE_EDITABLE_APPROVALS = ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "CHANGES_REQUIRED"] as const;

export function canChangeVehicleType(approval: string): boolean {
  return (VEHICLE_EDITABLE_APPROVALS as readonly string[]).includes(approval);
}

/** "1 h 30 m of 4 h · 12 of 40 km", from the server's `rental` block. */
export function rentalUsageText(usage: {
  hours: number;
  included_km: number;
  used_minutes: number;
  used_km: number;
}): string {
  const hours = Math.floor(usage.used_minutes / 60);
  const rest = usage.used_minutes % 60;
  const used = hours === 0 ? `${rest} m` : rest === 0 ? `${hours} h` : `${hours} h ${rest} m`;
  return `${used} of ${usage.hours} h · ${usage.used_km} of ${usage.included_km} km`;
}

/**
 * The limits Operations starts a new parcel card with (D5). Only a starting point: the saved card
 * is what customers see, and Operations changes it per area.
 */
export const PARCEL_DEFAULTS: Record<string, { weightKg: string; size: string }> = {
  BIKE: { weightKg: "10", size: "40 x 30 x 20 cm" },
  AUTO: { weightKg: "50", size: "1.3 x 3.5 x 3.3 ft" },
};

/** The server keeps the size label to this many characters. */
export const SIZE_LABEL_MAX = 40;

export interface ParcelLimits {
  max_parcel_weight_grams: number;
  parcel_size_label: string;
}

/** Kilograms typed in a box as the grams the server stores, or null when not a positive number. */
export function kgToGrams(raw: string): number | null {
  const value = Number(raw.trim());
  if (!raw.trim() || !Number.isFinite(value) || value <= 0) return null;
  const grams = Math.round(value * 1000);
  return grams > 0 ? grams : null;
}

/** Grams from the server as the text of the kilograms box ("10", "7.5"). */
export function gramsToKg(grams: number): string {
  return (grams / 1000).toString();
}

/** The weight and size boxes as the limits to save, or what is wrong with them. */
export function readParcelLimits(weightKg: string, size: string): { limits: ParcelLimits } | { error: string } {
  const grams = kgToGrams(weightKg);
  if (grams === null) return { error: "Check “Max weight (kg)”: a number above 0." };
  const label = size.trim();
  if (!label) return { error: "Check “Size”: say what size fits, for example 40 x 30 x 20 cm." };
  if (label.length > SIZE_LABEL_MAX) return { error: `Check “Size”: up to ${SIZE_LABEL_MAX} characters.` };
  return { limits: { max_parcel_weight_grams: grams, parcel_size_label: label } };
}

/** Only the limits that changed, since an edit saves a new version. */
export function changedParcelLimits(
  card: { max_parcel_weight_grams: number | null; parcel_size_label: string },
  limits: ParcelLimits,
): Partial<ParcelLimits> {
  const changed: Partial<ParcelLimits> = {};
  if (card.max_parcel_weight_grams !== limits.max_parcel_weight_grams) {
    changed.max_parcel_weight_grams = limits.max_parcel_weight_grams;
  }
  if (card.parcel_size_label !== limits.parcel_size_label) changed.parcel_size_label = limits.parcel_size_label;
  return changed;
}

/** "up to 10 kg · 40 x 30 x 20 cm", for a parcel card in the list. */
export function limitsText(card: { max_parcel_weight_grams: number | null; parcel_size_label: string }): string {
  if (card.max_parcel_weight_grams === null) return "";
  return `up to ${gramsToKg(card.max_parcel_weight_grams)} kg · ${card.parcel_size_label}`;
}

/** "24 h", or "3 days" when it is whole days. */
export function durationText(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) return hours === 24 ? "1 day" : `${hours / 24} days`;
  return `${hours} h`;
}
