import type { Schemas } from "@vsolve/api-client";

import {
  HALF_HOURS,
  addDays,
  clockLabel,
  shortDay,
  weekdayOf,
  type IsoDay,
} from "./day-calendar";
import {
  BODY_TYPES,
  VEHICLE_FUELS,
  gearboxesFor,
  type VehicleBodyType,
  type VehicleFeature,
  type VehicleFuel,
  type VehicleGearbox,
  type VehicleKind,
} from "./vehicle-listing";

/**
 * Finding a self-drive vehicle (customer screens C10 to C18), shared by the website and the app so
 * both offer the same dates, times and filters and say the same words about them.
 *
 * Everything here is pure. The server decides again: this only stops a customer from asking for
 * something it is sure to refuse.
 */

export type VehicleCard = Schemas["VehicleCard"];
export type PublicVehicle = Schemas["PublicVehicle"];
export type { VehicleKind } from "./vehicle-listing";

export const KIND_TABS: readonly { value: VehicleKind; label: string }[] = [
  { value: "CAR", label: "Cars" },
  { value: "BIKE", label: "Bikes" },
  { value: "SCOOTER", label: "Scooters" },
];

const FUEL: Record<VehicleFuel, string> = {
  PETROL: "Petrol",
  DIESEL: "Diesel",
  ELECTRIC: "Electric",
  CNG: "CNG",
  HYBRID: "Hybrid",
};
const GEARBOX: Record<VehicleGearbox, string> = {
  MANUAL: "Manual",
  AUTOMATIC: "Automatic",
  GEARED: "Geared",
  GEARLESS: "Gearless",
};
const BODY: Record<VehicleBodyType, string> = {
  HATCHBACK: "Hatchback",
  SEDAN: "Sedan",
  SUV: "SUV",
  MPV: "MPV",
};
const FEATURE: Record<VehicleFeature, string> = {
  AIR_CONDITIONING: "AC",
  BLUETOOTH: "Bluetooth",
  AIRBAGS: "Airbags",
};

// Words ---------------------------------------------------------------------------------------

/** Paise as "₹5,000", with paise only when there are any. */
export function rupees(paise: number): string {
  const whole = paise % 100 === 0;
  return `₹${(paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })}`;
}

const counted = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

export const daysLabel = (days: number): string => counted(days, "day");

/** "Automatic · Petrol · 5 seats" */
export function vehicleSpecs(
  vehicle: Pick<VehicleCard, "gearbox" | "fuel" | "seats" | "engine_cc">,
): string {
  return [
    GEARBOX[vehicle.gearbox],
    FUEL[vehicle.fuel],
    vehicle.seats ? `${vehicle.seats} seats` : "",
    !vehicle.seats && vehicle.engine_cc ? `${vehicle.engine_cc} cc` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export const distanceLimit = (kmPerDay: number | null): string =>
  kmPerDay === null ? "Unlimited km" : `${kmPerDay} km/day`;

/** "1.2 km away", or the area when no place was searched. */
export function whereabouts(vehicle: Pick<VehicleCard, "distance_km" | "area" | "city">): string {
  if (vehicle.distance_km === null) return vehicle.area || vehicle.city;
  return vehicle.distance_km < 1 ? "Under 1 km away" : `${vehicle.distance_km.toFixed(1)} km away`;
}

/** "Madhapur, Hyderabad" */
export const areaName = (vehicle: Pick<VehicleCard, "area" | "city">): string =>
  [vehicle.area, vehicle.city].filter(Boolean).join(", ");

/** "+ ₹250 fee · ₹3,000 refundable deposit" */
export function extraCosts(
  vehicle: Pick<VehicleCard, "platform_fee_paise" | "deposit_paise">,
  deposit = "refundable deposit",
): string {
  const parts = [
    vehicle.platform_fee_paise > 0 ? `${rupees(vehicle.platform_fee_paise)} fee` : "",
    vehicle.deposit_paise > 0 ? `${rupees(vehicle.deposit_paise)} ${deposit}` : "",
  ].filter(Boolean);
  return parts.length ? `+ ${parts.join(" · ")}` : "No fee or deposit";
}

/** "AC · Bluetooth", or a two-wheeler's helmets. */
export function included(
  vehicle: Pick<PublicVehicle, "kind" | "features" | "helmet_count" | "helmet_sizes">,
): string {
  if (vehicle.kind === "CAR") {
    return vehicle.features.map((feature) => FEATURE[feature]).join(" · ") || "Standard equipment";
  }
  if (vehicle.helmet_count === 0) return "No helmet. Bring your own.";
  return [counted(vehicle.helmet_count, "helmet"), vehicle.helmet_sizes].filter(Boolean).join(" · ");
}

export function resultsTitle(count: number, kind: VehicleKind, place: SearchPlace | null): string {
  const name = { CAR: "car", BIKE: "bike", SCOOTER: "scooter" }[kind];
  return `${counted(count, name)}${place ? " near you" : " available"}`;
}

export const kindPlural = (kind: VehicleKind): string =>
  ({ CAR: "cars", BIKE: "bikes", SCOOTER: "scooters" })[kind];

// Dates and times -----------------------------------------------------------------------------

/** The server's own limits (`vehicles/availability.py`). */
export const MAX_RENTAL_DAYS = 30;
export const MAX_DAYS_AHEAD = 180;
export const QUICK_DAYS = [1, 2, 3] as const;

const INDIA = "+05:30";
const DEFAULT_TIME = "10:00";

/** When the rental starts, and for how many 24-hour days. It ends at the same time of day. */
export interface RentalTimes {
  day: IsoDay;
  time: string;
  days: number;
}

/** The day and time in India now. */
export function indiaNow(now = Date.now()): { day: IsoDay; time: string } {
  const iso = new Date(now + 5.5 * 3_600_000).toISOString();
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export const defaultTimes = (now = Date.now()): RentalTimes => ({
  day: addDays(indiaNow(now).day, 1),
  time: DEFAULT_TIME,
  days: 1,
});

/** The start as the API takes it. */
export const startsAt = (times: Pick<RentalTimes, "day" | "time">): string =>
  `${times.day}T${times.time}:00${INDIA}`;

export const returnDay = (times: Pick<RentalTimes, "day" | "days">): IsoDay =>
  addDays(times.day, times.days);

/** "14 Jan, 10:00 AM" */
export const moment = (day: IsoDay, time: string): string => `${shortDay(day)}, ${clockLabel(time)}`;

/** What a vehicle's page says about when it is free. Null while no vehicle is chosen. */
export type VehicleDiary = Pick<PublicVehicle, "hours" | "busy" | "blocked_days">;

const at = (day: IsoDay, time: string) => Date.parse(startsAt({ day, time }));

function openHours(diary: VehicleDiary | null, day: IsoDay): { opens: string; closes: string } | null {
  if (!diary) return { opens: "06:00", closes: "22:00" };
  if (diary.hours.closed_dates.includes(day)) return null;
  const row = diary.hours.days.find((item) => item.weekday === weekdayOf(day));
  return row?.is_open && row.opens_at && row.closes_at
    ? { opens: row.opens_at.slice(0, 5), closes: row.closes_at.slice(0, 5) }
    : null;
}

export const hoursLabel = (diary: VehicleDiary, day: IsoDay): string => {
  const hours = openHours(diary, day);
  return hours ? `Open ${clockLabel(hours.opens)} – ${clockLabel(hours.closes)}` : "Closed";
};

/** Every reason a chosen time cannot be asked for. */
export type TimesProblem = "passed" | "tooFar" | "tooLong" | "booked" | "closed" | "returnClosed";

/** The first thing wrong with these times, for this vehicle or (null) for any. */
export function timesProblem(
  times: RentalTimes,
  diary: VehicleDiary | null = null,
  now = Date.now(),
): TimesProblem | null {
  const start = at(times.day, times.time);
  const last = returnDay(times);
  const end = at(last, times.time);
  if (start <= now) return "passed";
  if (start > now + MAX_DAYS_AHEAD * 86_400_000) return "tooFar";
  if (times.days > MAX_RENTAL_DAYS) return "tooLong";
  if (!diary) return null;
  if (
    diary.blocked_days.some((day) => day >= times.day && day <= last) ||
    diary.busy.some((slot) => start < Date.parse(slot.ends_at) && end > Date.parse(slot.starts_at))
  ) {
    return "booked";
  }
  const open = (day: IsoDay) => {
    const hours = openHours(diary, day);
    return hours !== null && times.time >= hours.opens && times.time <= hours.closes;
  };
  if (!open(times.day)) return "closed";
  if (!open(last)) return "returnClosed";
  return null;
}

export function problemText(problem: TimesProblem, times: RentalTimes): string {
  switch (problem) {
    case "passed":
      return "This time has passed. Choose a later time.";
    case "tooFar":
      return `Choose a start in the next ${MAX_DAYS_AHEAD} days.`;
    case "tooLong":
      return `The longest rental is ${MAX_RENTAL_DAYS} days.`;
    case "booked":
      return "These dates include a booked day. Choose a new range.";
    case "closed":
      return `Closed at ${clockLabel(times.time)} on ${shortDay(times.day)}. Choose a different time.`;
    case "returnClosed":
      return `Closed at ${clockLabel(times.time)} on ${shortDay(returnDay(times))}, your return day. Choose a different time.`;
  }
}

export type RentalDay = "past" | "free" | "taken" | "closed";

/** How one day of the calendar looks for this vehicle. A day free for some hours is still free. */
export function rentalDay(day: IsoDay, diary: VehicleDiary | null, now = Date.now()): RentalDay {
  const today = indiaNow(now).day;
  if (day < today || day > addDays(today, MAX_DAYS_AHEAD)) return "past";
  if (!diary) return "free";
  if (diary.blocked_days.includes(day)) return "taken";
  const hours = openHours(diary, day);
  const from = at(day, hours?.opens ?? "00:00");
  const to = hours ? at(day, hours.closes) : at(addDays(day, 1), "00:00");
  if (diary.busy.some((slot) => Date.parse(slot.starts_at) <= from && Date.parse(slot.ends_at) >= to)) {
    return "taken";
  }
  return hours ? "free" : "closed";
}

/** The range being chosen: a start, then a return day. */
export interface DayRange {
  start: IsoDay;
  end: IsoDay | null;
}

export type RangeProblem = "oneDay" | "tooLong" | "booked";

export const RANGE_TEXT: Record<RangeProblem, string> = {
  oneDay: "Minimum rental is one full day.",
  tooLong: `The longest rental is ${MAX_RENTAL_DAYS} days.`,
  booked: "These dates include a booked day. Choose a new range.",
};

const nights = (from: IsoDay, to: IsoDay) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** A tap on a day: the first sets the start, the next one after it the return day. */
export function tapDay(range: DayRange, day: IsoDay): { range: DayRange; problem: RangeProblem | null } {
  if (range.end !== null || day < range.start) return { range: { start: day, end: null }, problem: null };
  if (day === range.start) return { range, problem: "oneDay" };
  if (nights(range.start, day) > MAX_RENTAL_DAYS) return { range, problem: "tooLong" };
  return { range: { start: range.start, end: day }, problem: null };
}

export const rangeDays = (range: DayRange): number | null =>
  range.end === null ? null : nights(range.start, range.end);

/** A day in the range that is taken, so no time of day could work. */
export function rangeTaken(range: DayRange, diary: VehicleDiary | null, now = Date.now()): boolean {
  if (diary === null || range.end === null) return false;
  for (let day = range.start; day <= range.end; day = addDays(day, 1)) {
    if (rentalDay(day, diary, now) === "taken") return true;
  }
  return false;
}

export interface TimeSlot {
  time: string;
  label: string;
  /** Why it cannot be chosen, or null. */
  problem: TimesProblem | null;
}

const PARTS: readonly { title: string; until: string }[] = [
  { title: "Morning", until: "12:00" },
  { title: "Afternoon", until: "17:00" },
  { title: "Evening", until: "24:00" },
];

/** Collection times on the hour, inside the partner's hours that day. Empty when closed that day. */
export function timeSlots(
  day: IsoDay,
  days: number,
  diary: VehicleDiary | null = null,
  now = Date.now(),
): { title: string; slots: TimeSlot[] }[] {
  const hours = openHours(diary, day);
  if (!hours) return [];
  const slots = HALF_HOURS.filter(
    (time) =>
      time >= hours.opens &&
      time <= hours.closes &&
      // On the hour, and the first and last times even when they are on the half hour.
      (time.endsWith(":00") || time === hours.opens || time === hours.closes),
  ).map((time) => ({
    time,
    label: clockLabel(time),
    problem: timesProblem({ day, time, days }, diary, now),
  }));
  let from = "00:00";
  return PARTS.map(({ title, until }) => {
    const part = slots.filter((slot) => slot.time >= from && slot.time < until);
    from = until;
    return { title, slots: part };
  }).filter((part) => part.slots.length > 0);
}

// Search --------------------------------------------------------------------------------------

export interface SearchPlace {
  name: string;
  latitude: number;
  longitude: number;
}

/** "Madhapur, Hyderabad" from a long address. */
export const shortPlace = (address: string): string =>
  address
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(", ");

export type VehicleSort = "recommended" | "nearest" | "price" | "rating";

export const SORTS: readonly { value: VehicleSort; label: string }[] = [
  { value: "recommended", label: "Recommended" },
  { value: "nearest", label: "Nearest" },
  { value: "price", label: "Lowest price" },
  { value: "rating", label: "Highest rated" },
];

/** Chosen filters, one answer for each group. A group left out matches everything. */
export type VehicleFilters = Readonly<Record<string, string>>;

export interface FilterGroup {
  key: string;
  label: string;
  options: readonly { value: string; label: string }[];
}

const ENGINE_SPLIT_CC = 125;
const DELIVERY: FilterGroup = {
  key: "delivery",
  label: "Delivery",
  options: [{ value: "yes", label: "Delivery offered" }],
};

const named = <Value extends string>(values: readonly Value[], names: Record<Value, string>) =>
  values.map((value) => ({ value, label: names[value] }));

/** The filter groups for cars or two-wheelers, in the order shown. The daily price is a slider. */
export function filterGroups(kind: VehicleKind): readonly FilterGroup[] {
  const gearbox = { key: "gearbox", label: "Gearbox", options: named(gearboxesFor(kind), GEARBOX) };
  if (kind === "CAR") {
    return [
      gearbox,
      { key: "body", label: "Body type", options: named(BODY_TYPES, BODY) },
      { key: "fuel", label: "Fuel", options: named(VEHICLE_FUELS, FUEL) },
      {
        key: "seats",
        label: "Seats",
        options: [
          { value: "5", label: "5 or more" },
          { value: "7", label: "7 or more" },
        ],
      },
      { key: "km", label: "Km limit", options: [{ value: "unlimited", label: "Unlimited" }] },
      DELIVERY,
    ];
  }
  return [
    gearbox,
    { key: "fuel", label: "Fuel", options: named(["PETROL", "ELECTRIC"] as const, FUEL) },
    {
      key: "engine",
      label: "Engine size",
      options: [
        { value: "small", label: `Up to ${ENGINE_SPLIT_CC} cc` },
        { value: "large", label: `Above ${ENGINE_SPLIT_CC} cc` },
      ],
    },
    { key: "helmet", label: "Helmet", options: [{ value: "yes", label: "Helmet included" }] },
    DELIVERY,
  ];
}

/** Choosing the chosen answer again clears it. */
export function toggleFilter(filters: VehicleFilters, key: string, value: string): VehicleFilters {
  const { [key]: before, ...rest } = filters;
  return before === value ? rest : { ...rest, [key]: value };
}

/** The daily price slider, in rupees. Its far end means any price. */
export const priceSlider = (kind: VehicleKind) =>
  kind === "CAR" ? { min: 500, max: 10_000, step: 250 } : { min: 100, max: 3_000, step: 50 };

export function priceLimit(filters: VehicleFilters, kind: VehicleKind): number {
  return Number(filters.price ?? priceSlider(kind).max);
}

export function withPriceLimit(filters: VehicleFilters, kind: VehicleKind, limit: number): VehicleFilters {
  const rest = Object.fromEntries(Object.entries(filters).filter(([name]) => name !== "price")) as VehicleFilters;
  const { min, max, step } = priceSlider(kind);
  const stepped = Math.min(max, Math.max(min, Math.round(limit / step) * step));
  return stepped >= max ? rest : { ...rest, price: String(stepped) };
}

export const priceLimitLabel = (filters: VehicleFilters, kind: VehicleKind): string =>
  filters.price ? `Up to ${rupees(priceLimit(filters, kind) * 100)} a day` : "Any price";

/** Everything the customer has chosen on the search page. */
export interface VehicleSearch {
  kind: VehicleKind;
  place: SearchPlace | null;
  times: RentalTimes;
  text: string;
  sort: VehicleSort;
  filters: VehicleFilters;
}

export const newSearch = (now = Date.now()): VehicleSearch => ({
  kind: "CAR",
  place: null,
  times: defaultTimes(now),
  text: "",
  sort: "recommended",
  filters: {},
});

/** Cars and two-wheelers have different filters, so changing the kind clears them. */
export const withKind = (search: VehicleSearch, kind: VehicleKind): VehicleSearch =>
  kind === search.kind ? search : { ...search, kind, filters: {} };

export const filterCount = (search: Pick<VehicleSearch, "filters">): number =>
  Object.keys(search.filters).length;

export const isNarrowed = (search: Pick<VehicleSearch, "filters" | "text">): boolean =>
  filterCount(search) > 0 || search.text.trim() !== "";

export type VehicleQuery = NonNullable<
  import("@vsolve/api-client").paths["/api/v1/rentals/vehicles"]["get"]["parameters"]["query"]
>;

export function searchQuery(search: VehicleSearch): VehicleQuery {
  const { filters, place, times } = search;
  return {
    starts_at: startsAt(times),
    days: times.days,
    kind: search.kind,
    sort: search.sort,
    ...(search.text.trim() ? { q: search.text.trim() } : {}),
    ...(place ? { lat: place.latitude, lng: place.longitude } : {}),
    ...(filters.gearbox ? { gearbox: filters.gearbox as VehicleGearbox } : {}),
    ...(filters.body ? { body_type: filters.body as VehicleBodyType } : {}),
    ...(filters.fuel ? { fuel: filters.fuel as VehicleFuel } : {}),
    ...(filters.seats ? { seats: Number(filters.seats) } : {}),
    ...(filters.engine === "small" ? { max_engine_cc: ENGINE_SPLIT_CC } : {}),
    ...(filters.engine === "large" ? { min_engine_cc: ENGINE_SPLIT_CC + 1 } : {}),
    ...(filters.price ? { max_price: Number(filters.price) * 100 } : {}),
    ...(filters.km ? { unlimited_km: true } : {}),
    ...(filters.delivery ? { delivery: true } : {}),
    ...(filters.helmet ? { helmet: true } : {}),
  };
}

// Rates and terms -----------------------------------------------------------------------------

export function rateRows(vehicle: PublicVehicle): readonly { label: string; value: string }[] {
  return [
    { label: "Daily rent", value: rupees(vehicle.daily_rate_paise) },
    {
      label: "Refundable deposit",
      value: vehicle.deposit_paise > 0 ? rupees(vehicle.deposit_paise) : "None",
    },
    {
      label: "Distance",
      value: vehicle.km_limit_per_day === null ? "Unlimited" : `${vehicle.km_limit_per_day} km/day`,
    },
    ...(vehicle.km_limit_per_day === null
      ? []
      : [{ label: "Extra distance", value: `${rupees(vehicle.extra_km_paise)}/km` }]),
    {
      label: vehicle.fuel === "ELECTRIC" ? "Battery" : "Fuel",
      value: "Return at the same level",
    },
  ];
}

export type TermTopic =
  | "distance"
  | "fuel"
  | "late"
  | "cancel"
  | "deposit"
  | "driver"
  | "insurance"
  | "fines";

function graceText(minutes: number): string {
  if (minutes === 0) return "";
  return minutes % 60 === 0 ? `${counted(minutes / 60, "hour")} of grace, then ` : `${minutes} minutes of grace, then `;
}

/** When a full refund ends, from the rules in force. Null until Operations has set them. */
export function cancelText(terms: PublicVehicle["terms"]): string | null {
  if (!terms) return null;
  const { free_cancel_hours: hours, late_cancel_refund_percent: percent } = terms;
  if (hours === 0 || percent === 100) return "Free cancellation until you get the vehicle.";
  const later = percent === 0 ? "No rent refund after that." : `${percent}% of the rent after that.`;
  return `Full refund up to ${counted(hours, "hour")} before collection. ${later}`;
}

/** What a cancelled or finished rental gives back, in two plain points for the pop-up. */
export function cancelPoints(
  terms: PublicVehicle["terms"],
  hasDeposit: boolean,
): readonly { when: "before" | "after"; title: string; text: string }[] {
  if (!terms) return [];
  const free = terms.free_cancel_hours === 0 || terms.late_cancel_refund_percent === 100;
  return [
    {
      when: "before",
      title: "Before you get the vehicle",
      text: free ? "Cancel and get all your money back." : (cancelText(terms) ?? ""),
    },
    {
      when: "after",
      title: "After you get the vehicle",
      text: hasDeposit ? "Only your deposit comes back, minus any charges." : "No refund.",
    },
  ];
}

export function termRows(
  vehicle: PublicVehicle,
): readonly { topic: TermTopic; title: string; text: string }[] {
  const { terms } = vehicle;
  const cancel = cancelText(terms);
  const late = `${rupees(vehicle.late_fee_per_hour_paise)} an hour.`;
  const electric = vehicle.fuel === "ELECTRIC";
  return [
    {
      topic: "distance",
      title: "Distance",
      text:
        vehicle.km_limit_per_day === null
          ? "Unlimited."
          : `${vehicle.km_limit_per_day} km/day, then ${rupees(vehicle.extra_km_paise)}/km.`,
    },
    {
      topic: "fuel",
      title: electric ? "Battery" : "Fuel",
      text: "Return at the collection level.",
    },
    {
      topic: "late",
      title: "Late return",
      text: terms && terms.grace_minutes > 0 ? `${graceText(terms.grace_minutes)}${late}` : late,
    },
    ...(cancel ? [{ topic: "cancel" as const, title: "Cancellation", text: cancel }] : []),
    {
      topic: "deposit",
      title: "Deposit",
      text:
        vehicle.deposit_paise > 0
          ? `${rupees(vehicle.deposit_paise)}, refundable after inspection.`
          : "No deposit.",
    },
    {
      topic: "driver",
      title: "Who may drive",
      text: `Only the licence holder${terms ? `, aged ${terms.minimum_age} or over` : ""}.`,
    },
    { topic: "insurance", title: "Insurance", text: "Check your vehicle’s policy for cover." },
    { topic: "fines", title: "Fines and tolls", text: "You pay charges from your rental." },
  ];
}

/** "3 vehicles · On V Solve Hub since January 2027" */
export function hostLine(host: PublicVehicle["host"]): string {
  const since = new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(host.member_since));
  return `${counted(host.vehicle_count, "vehicle")} · On V Solve Hub since ${since}`;
}

const DAY_SAID: Record<RentalDay, string> = {
  past: "not available",
  free: "free",
  taken: "unavailable",
  closed: "partner closed",
};

/** What a screen reader says for a day of the calendar. */
export const dayName = (day: IsoDay, state: RentalDay, chosen: boolean): string =>
  `${shortDay(day)}, ${chosen ? "selected" : DAY_SAID[state]}`;

// Addresses ------------------------------------------------------------------------------------

/** The same on the website and in the app, so a shared link opens in either. */
export const SELF_DRIVE_PATH = "/rentals/self-drive";
export const vehiclePath = (id: string): string => `${SELF_DRIVE_PATH}/${id}`;
