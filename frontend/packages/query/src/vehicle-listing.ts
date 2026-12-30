import type { Schemas } from "@vsolve/api-client";

/**
 * Listing a self-drive vehicle (partner screens P12 to P18), shared by the website and the app so
 * both ask for the same things, check them the same way and send the same values.
 *
 * Everything here is pure. Words are message keys from `vehicle-listing-copy`; the server checks
 * every rule again.
 */

export type Vehicle = Schemas["PartnerVehicle"];
export type VehicleKind = Vehicle["kind"];
export type VehicleState = Vehicle["state"];
export type VehicleFuel = Vehicle["fuel"];
export type VehicleGearbox = Vehicle["gearbox"];
export type VehicleBodyType = Exclude<Vehicle["body_type"], "">;
export type VehicleFeature = Vehicle["features"][number];
export type VehicleAngle = Vehicle["photos"][number]["angle"];
export type VehiclePaper = Vehicle["papers"][number];
export type VehiclePaperKind = VehiclePaper["kind"];
export type VehicleWrite = Schemas["VehicleWriteRequest"];
export type VehiclePatch = Schemas["PatchedVehicleWriteRequest"];

/** The app's and the website's `t`. */
export type Translate = (key: string, params?: Record<string, string | number>) => string;
export type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const VEHICLE_KINDS: readonly VehicleKind[] = ["CAR", "BIKE", "SCOOTER"];
export const VEHICLE_FUELS: readonly VehicleFuel[] = ["PETROL", "DIESEL", "ELECTRIC", "CNG", "HYBRID"];
export const BODY_TYPES: readonly VehicleBodyType[] = ["HATCHBACK", "SEDAN", "SUV", "MPV"];
export const CAR_FEATURES: readonly VehicleFeature[] = ["AIR_CONDITIONING", "BLUETOOTH", "AIRBAGS"];
export const SEAT_CHOICES = [4, 5, 6, 7, 8, 9] as const;
export const HELMET_CHOICES = [0, 1, 2] as const;

export function gearboxesFor(kind: VehicleKind): readonly VehicleGearbox[] {
  return kind === "CAR" ? ["AUTOMATIC", "MANUAL"] : ["GEARED", "GEARLESS"];
}

// Photos --------------------------------------------------------------------------------------

export const MAX_VEHICLE_PHOTOS = 8;

/** One place in the photo grid. The extra places at the end all hold an "other" photo. */
export interface PhotoSlot {
  id: string;
  angle: VehicleAngle;
  required: boolean;
}

const REQUIRED_SLOTS: readonly PhotoSlot[] = (["FRONT", "REAR", "LEFT", "RIGHT"] as const).map(
  (angle) => ({ id: angle, angle, required: true }),
);

export function photoSlots(kind: VehicleKind): readonly PhotoSlot[] {
  const named: readonly VehicleAngle[] = kind === "CAR" ? ["INTERIOR", "DASHBOARD"] : ["DASHBOARD"];
  const slots = [
    ...REQUIRED_SLOTS,
    ...named.map((angle) => ({ id: angle, angle, required: false })),
  ];
  const extra = Array.from({ length: MAX_VEHICLE_PHOTOS - slots.length }, (_, index) => ({
    id: `OTHER-${index + 1}`,
    angle: "OTHER" as const,
    required: false,
  }));
  return [...slots, ...extra];
}

/** The photos chosen so far: a stored address for each place, and which one is the cover. */
export interface VehiclePhotos {
  bySlot: Readonly<Record<string, string>>;
  cover: string | null;
}

export const NO_PHOTOS: VehiclePhotos = { bySlot: {}, cover: null };

export function photosOf(vehicle: Pick<Vehicle, "kind" | "photos">): VehiclePhotos {
  const slots = photoSlots(vehicle.kind);
  const bySlot: Record<string, string> = {};
  let cover: string | null = null;
  for (const photo of vehicle.photos) {
    // A place of its own kind, else any free "other" place, so no photo is lost on an edit.
    const slot =
      slots.find((item) => item.angle === photo.angle && !bySlot[item.id]) ??
      slots.find((item) => item.angle === "OTHER" && !bySlot[item.id]);
    if (!slot) continue;
    bySlot[slot.id] = photo.url;
    cover ??= slot.id;
  }
  return { bySlot, cover };
}

export function withPhoto(photos: VehiclePhotos, slotId: string, url: string): VehiclePhotos {
  return { bySlot: { ...photos.bySlot, [slotId]: url }, cover: photos.cover ?? slotId };
}

export function withoutPhoto(photos: VehiclePhotos, slotId: string): VehiclePhotos {
  const bySlot = Object.fromEntries(Object.entries(photos.bySlot).filter(([id]) => id !== slotId));
  const cover = photos.cover === slotId ? (Object.keys(bySlot)[0] ?? null) : photos.cover;
  return { bySlot, cover };
}

/** The photos as the server stores them: the cover first, then in the order of the grid. */
export function photosBody(
  kind: VehicleKind,
  photos: VehiclePhotos,
): { url: string; angle: VehicleAngle }[] {
  const taken = photoSlots(kind).filter((slot) => photos.bySlot[slot.id]);
  const cover = taken.find((slot) => slot.id === photos.cover);
  const ordered = cover ? [cover, ...taken.filter((slot) => slot !== cover)] : taken;
  return ordered.map((slot) => ({ url: photos.bySlot[slot.id] as string, angle: slot.angle }));
}

export function missingAngles(kind: VehicleKind, photos: VehiclePhotos): readonly VehicleAngle[] {
  return photoSlots(kind)
    .filter((slot) => slot.required && !photos.bySlot[slot.id])
    .map((slot) => slot.angle);
}

// Step 1: details -----------------------------------------------------------------------------

/** Step 1 as typed. */
export interface VehicleDetails {
  kind: VehicleKind;
  make: string;
  model: string;
  number: string;
  year: string;
  colour: string;
  fuel: VehicleFuel;
  gearbox: VehicleGearbox;
  /** Cars only. Empty until chosen. */
  bodyType: VehicleBodyType | "";
  seats: string;
  engine: string;
  features: readonly VehicleFeature[];
  helmets: string;
  helmetSizes: string;
}

export function detailsOf(vehicle: Vehicle | null): VehicleDetails {
  return {
    kind: vehicle?.kind ?? "CAR",
    make: vehicle?.make ?? "",
    model: vehicle?.model ?? "",
    number: vehicle?.registration_number ?? "",
    year: vehicle ? String(vehicle.year) : "",
    colour: vehicle?.colour ?? "",
    fuel: vehicle?.fuel ?? "PETROL",
    gearbox: vehicle?.gearbox ?? "MANUAL",
    bodyType: vehicle?.body_type ?? "",
    seats: String(vehicle?.seats ?? 5),
    engine: vehicle?.engine_cc ? String(vehicle.engine_cc) : "",
    features: vehicle?.features ?? [],
    helmets: String(vehicle && vehicle.kind !== "CAR" ? vehicle.helmet_count : 1),
    helmetSizes: vehicle?.helmet_sizes ?? "",
  };
}

/** Another kind of vehicle has another gearbox. What was typed stays. */
export function withKind(details: VehicleDetails, kind: VehicleKind): VehicleDetails {
  const gearboxes = gearboxesFor(kind);
  if (gearboxes.includes(details.gearbox)) return { ...details, kind };
  return { ...details, kind, gearbox: kind === "SCOOTER" ? "GEARLESS" : (gearboxes[0] as VehicleGearbox) };
}

/** An electric bike or scooter has no engine size. */
export function asksEngine(details: Pick<VehicleDetails, "kind" | "fuel">): boolean {
  return details.kind !== "CAR" && details.fuel !== "ELECTRIC";
}

const FIRST_YEAR = 1990;
const VEHICLE_NUMBER = /^(?:[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/;

/** A message key for each field that needs another look. */
export type FieldErrors<Field extends string> = Partial<Record<Field, string>>;

const isWhole = (value: string) => /^\d{1,7}$/.test(value.trim());

export function detailsErrors(
  details: VehicleDetails,
  thisYear: number,
): FieldErrors<keyof VehicleDetails> {
  const errors: FieldErrors<keyof VehicleDetails> = {};
  if (!details.make.trim()) errors.make = "vehicles.error.make";
  if (!details.model.trim()) errors.model = "vehicles.error.model";
  if (!VEHICLE_NUMBER.test(details.number.toUpperCase().replace(/[^A-Z0-9]/g, ""))) {
    errors.number = "vehicles.error.number";
  }
  const year = Number(details.year);
  if (!isWhole(details.year) || year < FIRST_YEAR || year > thisYear + 1) {
    errors.year = "vehicles.error.year";
  }
  if (!details.colour.trim()) errors.colour = "vehicles.error.colour";
  if (details.kind === "CAR" && !details.bodyType) errors.bodyType = "vehicles.error.bodyType";
  if (asksEngine(details)) {
    const engine = Number(details.engine);
    if (!isWhole(details.engine) || engine < 40 || engine > 2500) {
      errors.engine = "vehicles.error.engine";
    }
  }
  return errors;
}

export function detailsBody(details: VehicleDetails, photos: VehiclePhotos): VehicleWrite {
  const car = details.kind === "CAR";
  return {
    kind: details.kind,
    make: details.make.trim(),
    model: details.model.trim(),
    registration_number: details.number.trim(),
    year: Number(details.year),
    colour: details.colour.trim(),
    fuel: details.fuel,
    gearbox: details.gearbox,
    body_type: car ? details.bodyType : "",
    seats: car ? Number(details.seats) : null,
    engine_cc: asksEngine(details) ? Number(details.engine) : null,
    features: car ? [...details.features] : [],
    helmet_count: car ? 0 : Number(details.helmets),
    helmet_sizes: car || details.helmets === "0" ? "" : details.helmetSizes.trim(),
    photos: photosBody(details.kind, photos),
  };
}

// Step 2: papers ------------------------------------------------------------------------------

export const PAPER_CONTENT_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;

const PAPER_TONES: Record<VehiclePaper["state"], Tone> = {
  MISSING: "warning",
  CHECKING: "info",
  APPROVED: "success",
  REJECTED: "danger",
  EXPIRES_SOON: "warning",
  EXPIRED: "danger",
};

export const paperTone = (paper: VehiclePaper): Tone => PAPER_TONES[paper.state];

const DAY_MS = 86_400_000;

/** `today` and `iso` are `YYYY-MM-DD`. */
export function daysUntil(iso: string, today: string): number {
  return Math.round((Date.parse(iso) - Date.parse(today)) / DAY_MS);
}

export function paperLabel(paper: VehiclePaper, today: string, t: Translate): string {
  if (paper.state === "EXPIRES_SOON" && paper.expires_on) {
    const count = Math.max(0, daysUntil(paper.expires_on, today));
    return count === 0
      ? t("vehicles.paper.expiresToday")
      : t("vehicles.paper.expiresIn", { count });
  }
  return t(`vehicles.paper.state.${paper.state}`);
}

/** The server takes a new date only for a paper nobody has approved yet. */
export const canEditExpiry = (paper: VehiclePaper): boolean => paper.state === "CHECKING";

/** Why this paper still stops the vehicle, as a message key, or null when it does not. */
export function paperProblem(paper: VehiclePaper): string | null {
  if (paper.state === "MISSING") return "vehicles.paper.todo.upload";
  if (paper.state === "REJECTED" || paper.state === "EXPIRED") return "vehicles.paper.todo.replace";
  return paper.expires_on === null ? "vehicles.paper.todo.date" : null;
}

/** "31052028" -> "31/05/2028", as it is typed. */
export function typedDate(text: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("/");
}

/** "31/05/2028" -> "2028-05-31". Null while it is not a real date. */
export function isoFromTyped(text: string): string | null {
  const [, day, month, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text) ?? [];
  if (!day || !month || !year) return null;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

export function typedFromIso(iso: string | null): string {
  const [year, month, day] = (iso ?? "").split("-");
  return year && month && day ? `${day}/${month}/${year}` : "";
}

// Step 3: price -------------------------------------------------------------------------------

export interface VehiclePin {
  latitude: string;
  longitude: string;
}

/** Step 3 as typed, in rupees. */
export interface VehiclePrice {
  daily: string;
  deposit: string;
  unlimited: boolean;
  kmPerDay: string;
  extraKm: string;
  lateFee: string;
  address: string;
  area: string;
  city: string;
  pincode: string;
  pin: VehiclePin | null;
  delivery: boolean;
  goLive: boolean;
}

const rupees = (paise: number) => (paise > 0 ? String(paise / 100) : "");

export function priceOf(vehicle: Vehicle): VehiclePrice {
  const priced = vehicle.daily_rate_paise > 0;
  return {
    daily: rupees(vehicle.daily_rate_paise),
    // 0 is a real choice once the price has been saved.
    deposit: priced ? String(vehicle.deposit_paise / 100) : rupees(vehicle.deposit_paise),
    unlimited: priced && vehicle.km_limit_per_day === null,
    kmPerDay: vehicle.km_limit_per_day === null ? "" : String(vehicle.km_limit_per_day),
    extraKm: vehicle.km_limit_per_day === null ? "" : String(vehicle.extra_km_paise / 100),
    lateFee: String(vehicle.late_fee_per_hour_paise / 100),
    address: vehicle.pickup_address_line,
    area: vehicle.pickup_area,
    city: vehicle.pickup_city,
    pincode: vehicle.pickup_pincode,
    pin:
      vehicle.pickup_latitude && vehicle.pickup_longitude
        ? { latitude: vehicle.pickup_latitude, longitude: vehicle.pickup_longitude }
        : null,
    delivery: vehicle.delivery_available,
    goLive: vehicle.go_live_when_approved,
  };
}

const RUPEES = /^\d{1,7}(?:\.\d{1,2})?$/;
/** Null when it is not an amount. Kept in whole paise. */
export function paiseFrom(text: string): number | null {
  const amount = text.replace(/[,\s₹]/g, "");
  return RUPEES.test(amount) ? Math.round(Number(amount) * 100) : null;
}

export function priceErrors(price: VehiclePrice): FieldErrors<keyof VehiclePrice> {
  const errors: FieldErrors<keyof VehiclePrice> = {};
  if ((paiseFrom(price.daily) ?? 0) < 100) errors.daily = "vehicles.error.daily";
  if (paiseFrom(price.deposit) === null) errors.deposit = "vehicles.error.amount";
  if (!price.unlimited) {
    const km = Number(price.kmPerDay);
    if (!isWhole(price.kmPerDay) || km < 1 || km > 10000) errors.kmPerDay = "vehicles.error.km";
    if (paiseFrom(price.extraKm) === null) errors.extraKm = "vehicles.error.amount";
  }
  if (paiseFrom(price.lateFee) === null) errors.lateFee = "vehicles.error.amount";
  if (!price.address.trim()) errors.address = "vehicles.error.address";
  if (!price.city.trim()) errors.city = "vehicles.error.city";
  if (!/^[1-9]\d{5}$/.test(price.pincode.trim())) errors.pincode = "vehicles.error.pincode";
  if (price.pin === null) errors.pin = "vehicles.error.pin";
  return errors;
}

export function priceBody(price: VehiclePrice): VehiclePatch {
  return {
    daily_rate_paise: paiseFrom(price.daily) ?? 0,
    deposit_paise: paiseFrom(price.deposit) ?? 0,
    km_limit_per_day: price.unlimited ? null : Number(price.kmPerDay),
    extra_km_paise: price.unlimited ? 0 : (paiseFrom(price.extraKm) ?? 0),
    late_fee_per_hour_paise: paiseFrom(price.lateFee) ?? 0,
    pickup_address_line: price.address.trim(),
    pickup_area: price.area.trim(),
    pickup_city: price.city.trim(),
    pickup_pincode: price.pincode.trim(),
    pickup_latitude: price.pin?.latitude ?? null,
    pickup_longitude: price.pin?.longitude ?? null,
    delivery_available: price.delivery,
    go_live_when_approved: price.goLive,
  };
}

// The list and the listing's state ------------------------------------------------------------

export const FLEET_FILTERS = ["ALL", "LIVE", "PAUSED", "IN_REVIEW", "NEEDS_ACTION"] as const;
export type FleetFilter = (typeof FLEET_FILTERS)[number];

const NEEDS_ACTION: readonly VehicleState[] = ["DRAFT", "CHANGES_NEEDED", "PAPERS_EXPIRED"];

export function inFilter(vehicle: Pick<Vehicle, "state">, filter: FleetFilter): boolean {
  if (filter === "ALL") return true;
  if (filter === "NEEDS_ACTION") return NEEDS_ACTION.includes(vehicle.state);
  return vehicle.state === filter;
}

const STATE_TONES: Record<VehicleState, Tone> = {
  DRAFT: "neutral",
  IN_REVIEW: "warning",
  LIVE: "success",
  PAUSED: "info",
  CHANGES_NEEDED: "danger",
  PAPERS_EXPIRED: "danger",
};

export const stateTone = (state: VehicleState): Tone => STATE_TONES[state];
export const stateKey = (state: VehicleState): string => `vehicles.state.${state}`;

/** Only an approved vehicle has the Live switch. */
export const hasLiveSwitch = (state: VehicleState): boolean => state === "LIVE" || state === "PAUSED";

/** Changing photos, details or papers of one of these takes it off sale until it is checked. */
export const isApproved = (state: VehicleState): boolean =>
  hasLiveSwitch(state) || state === "PAPERS_EXPIRED";

export const VEHICLE_PAGES = ["details", "papers", "price", "preview", "status"] as const;
export type VehiclePage = (typeof VEHICLE_PAGES)[number];

export const VEHICLES_PATH = "/rentals/vehicles";
export const vehiclePath = (id: string, page?: VehiclePage): string =>
  page ? `${VEHICLES_PATH}/${id}/${page}` : `${VEHICLES_PATH}/${id}`;

const priceIsSet = (vehicle: Vehicle) =>
  vehicle.daily_rate_paise > 0 &&
  Boolean(vehicle.pickup_address_line && vehicle.pickup_city && vehicle.pickup_pincode) &&
  vehicle.pickup_latitude !== null;

/** The first step that still needs something, or the preview when nothing does. */
export function nextPage(vehicle: Vehicle): VehiclePage {
  if (missingAngles(vehicle.kind, photosOf(vehicle)).length > 0) return "details";
  if (vehicle.papers.some((paper) => paperProblem(paper) !== null)) return "papers";
  return priceIsSet(vehicle) ? "preview" : "price";
}

/** Ready to send, or to send again after changes were asked for. */
export const canSubmit = (vehicle: Vehicle): boolean =>
  (vehicle.state === "DRAFT" || vehicle.state === "CHANGES_NEEDED") && vehicle.todo.length === 0;

/** Where a card in the list leads: on with the listing, to what is wrong, or to the edit page. */
export function cardPage(vehicle: Vehicle): VehiclePage | undefined {
  if (vehicle.state === "DRAFT") return nextPage(vehicle);
  if (vehicle.state === "IN_REVIEW" || vehicle.state === "CHANGES_NEEDED") return "status";
  return vehicle.state === "PAPERS_EXPIRED" ? "papers" : undefined;
}

export const cardActionKey = (state: VehicleState): string => `vehicles.card.action.${state}`;

/** "Automatic · Petrol · 5 seats" */
export function vehicleLine(vehicle: Vehicle, t: Translate): string {
  return [
    t(`vehicles.gearbox.${vehicle.gearbox}`),
    t(`vehicles.fuel.${vehicle.fuel}`),
    vehicle.seats ? t("vehicles.seats", { count: vehicle.seats }) : null,
    vehicle.engine_cc ? t("vehicles.engineSize", { cc: vehicle.engine_cc }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What comes with the vehicle, for the preview's "Included". */
export function includedLine(vehicle: Vehicle, t: Translate): string {
  if (vehicle.kind === "CAR") {
    return vehicle.features.length > 0
      ? vehicle.features.map((feature) => t(`vehicles.feature.${feature}`)).join(" · ")
      : t("vehicles.preview.standard");
  }
  if (vehicle.helmet_count === 0) return t("vehicles.preview.noHelmet");
  const helmets = t("vehicles.preview.helmets", { count: vehicle.helmet_count });
  return vehicle.helmet_sizes ? `${helmets} · ${vehicle.helmet_sizes}` : helmets;
}

// The calendar --------------------------------------------------------------------------------

export type VehicleCalendar = Schemas["VehicleCalendar"];
export type BlockReason = VehicleCalendar["blocks"][number]["reason"];
export const BLOCK_REASONS: readonly BlockReason[] = ["SERVICING", "PERSONAL_USE"];

export const HOURS_PATH = `${VEHICLES_PATH}/hours`;
export const calendarPath = (id?: string): string =>
  id ? `${VEHICLES_PATH}/calendar?vehicle=${id}` : `${VEHICLES_PATH}/calendar`;

export type CalendarDay = "past" | "free" | "booked" | "blocked";

export function calendarDay(calendar: VehicleCalendar, day: string): CalendarDay {
  if (day < calendar.first_day || day > calendar.last_day) return "past";
  if (calendar.booked_days.includes(day)) return "booked";
  return calendar.blocks.some((block) => block.day === day) ? "blocked" : "free";
}
