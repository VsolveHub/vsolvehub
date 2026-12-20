import { isApiRequestError } from "@vsolve/api-client";
import { UserFacingError, friendlyErrorMessage } from "@vsolve/query";

import type { StayProperty, StayRoom, StayUnit } from "../queries";

export type RoomGroup = { root: StayUnit; configurations: StayUnit[] };

export function roomGroups(units: StayUnit[]): RoomGroup[] {
  const groups = new Map<string, RoomGroup>();
  for (const unit of units) {
    const key = unit.room_type || unit.id;
    const group = groups.get(key) ?? { root: units.find((u) => u.id === key) ?? unit, configurations: [] };
    group.configurations.push(unit);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function configurationFacilities(
  unit: Pick<StayUnit, "attributes"> & { custom_features?: string[] },
): string[] {
  const a = (unit.attributes ?? {}) as Record<string, unknown>;
  return [
    typeof a.ac === "string" ? a.ac : null,
    a.balcony === "Private" ? "Private balcony" : a.balcony === "Shared" ? "Shared balcony" : null,
    typeof a.bathroom === "string" ? `${a.bathroom} bathroom` : null,
    typeof a.furnishing === "string" ? a.furnishing : null,
    ...(Array.isArray(a.facilities) ? a.facilities.filter((f): f is string => typeof f === "string") : []),
    // The host's own words, typed in "Add your own" (proposal 0032).
    ...(Array.isArray(unit.custom_features) ? unit.custom_features.filter((f) => typeof f === "string") : []),
  ].filter((v): v is string => Boolean(v));
}

export function configName(unit: StayUnit): string {
  return unit.configuration_name || configurationFacilities(unit).slice(0, 2).join(" · ") || "Standard";
}

export function matchingRooms(rooms: StayRoom[], status: string, floor: string): StayRoom[] {
  return rooms.filter((r) => (!status || r.status === status) && (!floor || (r.floor || "__none__") === floor));
}

/**
 * Names of the configurations (and named photo sets) that have rooms but no photo. Guests search
 * by room photo, so a set without one never gets a card, however many photos the building has.
 */
export function configurationsWithoutPhoto(units: StayUnit[]): string[] {
  const names: string[] = [];
  for (const unit of units) {
    const rooms = unit.rooms ?? [];
    if (!rooms.length) continue;
    const base = unit.room_type ? `${unit.name} · ${configName(unit)}` : unit.name;
    const looks = unit.looks ?? [];
    if (!looks.length) {
      if (!(unit.media ?? []).length) names.push(base);
      continue;
    }
    for (const look of looks) {
      if ((look.media ?? []).length || !rooms.some(room => room.look === look.id)) continue;
      names.push(look.name ? `${base} · ${look.name}` : base);
    }
  }
  return names;
}

export function roomTypeSuggestions(property: StayProperty, suggestions?: string[]): string[] {
  if (suggestions?.length) return suggestions;
  return property.room_style === "SHARED"
    ? ["Single Room", "Double Sharing", "Triple Sharing", "Four Sharing", "Dormitory Bed"]
    : ["Single Room", "Double Room", "Deluxe Room", "Executive Room", "Studio", "Suite", "1 BHK", "2 BHK", "3 BHK"];
}

export type InitialRoomGroup = { id: number; floor: string; mode: "numbers" | "quantity"; numbers: string; quantity: string };

/** Most rooms one entry may create; the server takes the same. */
export const MAX_ROOMS_PER_ENTRY = 50;

export type RoomNumberProblem = "mixedPrefix" | "backwards" | "tooMany" | "repeated";

/**
 * A room-number entry the host has to fix. `code` lets a screen show it in the host's language;
 * the English message stays for callers that show `message` as it is.
 */
export class RoomNumberError extends UserFacingError {
  constructor(
    readonly code: RoomNumberProblem,
    readonly part: string,
    message: string,
  ) {
    super(message);
    this.name = "RoomNumberError";
  }
}

/**
 * "101-105, 110, G1" → ["101", "102", "103", "104", "105", "110", "G1"].
 *
 * A range needs both ends to share a prefix and their digits ("G01-G05" keeps the zero), so a
 * host types a floor of rooms once instead of one number at a time. A number listed twice,
 * ignoring case, is refused here rather than by the server.
 */
export function parseRoomNumbers(input: string): string[] {
  const numbers: string[] = [];
  for (const part of input.split(",").map((piece) => piece.trim()).filter(Boolean)) {
    const range = /^([A-Za-z]*)(\d+)\s*[-–]\s*([A-Za-z]*)(\d+)$/.exec(part);
    if (!range) {
      numbers.push(part);
      continue;
    }
    const [, prefix = "", from = "", endPrefix = "", to = ""] = range;
    if (endPrefix && endPrefix.toLowerCase() !== prefix.toLowerCase()) {
      throw new RoomNumberError("mixedPrefix", part, `"${part}" mixes two different room prefixes.`);
    }
    const start = Number(from);
    const end = Number(to);
    if (end < start) throw new RoomNumberError("backwards", part, `"${part}" counts backwards.`);
    if (end - start + 1 > MAX_ROOMS_PER_ENTRY) {
      throw new RoomNumberError("tooMany", part, `Add up to ${MAX_ROOMS_PER_ENTRY} rooms at a time.`);
    }
    const width = from.length;
    for (let value = start; value <= end; value += 1) {
      numbers.push(`${prefix}${String(value).padStart(width, "0")}`);
    }
  }
  const seen = new Set<string>();
  for (const number of numbers) {
    const key = number.toLocaleLowerCase();
    if (seen.has(key)) throw new RoomNumberError("repeated", number, `Room ${number} is listed twice.`);
    seen.add(key);
  }
  return numbers;
}

/**
 * A new room type's first rooms as calls to the rooms endpoint: one per floor, at most
 * `MAX_ROOMS_PER_ENTRY` numbers each, floors and numbers in the order typed. The server makes a
 * room type with no rooms (proposal 0032), so these go in right after it.
 */
export function roomBatches(inventory: { room_numbers: string[]; room_floors: string[] }): Array<{ floor: string; numbers: string[] }> {
  const byFloor = new Map<string, string[]>();
  inventory.room_numbers.forEach((number, index) => {
    const floor = inventory.room_floors[index] ?? "";
    byFloor.set(floor, [...(byFloor.get(floor) ?? []), number]);
  });
  const batches: Array<{ floor: string; numbers: string[] }> = [];
  for (const [floor, numbers] of byFloor) {
    for (let start = 0; start < numbers.length; start += MAX_ROOMS_PER_ENTRY) {
      batches.push({ floor, numbers: numbers.slice(start, start + MAX_ROOMS_PER_ENTRY) });
    }
  }
  return batches;
}

/**
 * How many rooms the host typed: "101-110, 120" is eleven, as saving will make them. A typo that
 * cannot be read falls back to counting the comma-separated entries; saving names the problem.
 */
export function roomNumberCount(input: string): number {
  try {
    return parseRoomNumbers(input).length;
  } catch {
    return input.split(",").filter((part) => part.trim()).length;
  }
}

/** Reconcile retries against the server, including a successful POST whose response was lost. */
export function missingRoomBatches(
  inventory: { room_numbers: string[]; room_floors: string[] },
  units: Pick<StayUnit, "id" | "rooms">[],
  unitId: string,
) {
  const existing = new Map(units.flatMap(unit => (unit.rooms ?? []).map(room =>
    [room.number.toLocaleLowerCase(), { unitId: unit.id, floor: room.floor }] as const,
  )));
  return roomBatches(inventory).flatMap(batch => {
    const numbers = batch.numbers.filter(number => {
      const room = existing.get(number.toLocaleLowerCase());
      if (!room) return true;
      if (room.unitId !== unitId || room.floor !== batch.floor) {
        throw new UserFacingError("This room number already exists in the property.");
      }
      return false;
    });
    return numbers.length ? [{ ...batch, numbers }] : [];
  });
}

export function buildRoomInventory(groups: InitialRoomGroup[], existing: StayRoom[]) {
  const used = new Set(existing.map((r) => r.number.toLocaleLowerCase()));
  const room_numbers: string[] = [];
  const room_floors: string[] = [];
  let counter = 1;
  for (const group of groups) {
    let numbers: string[];
    if (group.mode === "numbers") {
      numbers = parseRoomNumbers(group.numbers);
      if (!numbers.length) throw new UserFacingError("Enter room numbers, or choose Enter quantity.");
    } else {
      const count = Number(group.quantity);
      if (!Number.isInteger(count) || count < 1 || count > 500) throw new UserFacingError("Enter a quantity between 1 and 500.");
      numbers = Array.from({ length: count }, () => {
        while (used.has(`room ${counter}`)) counter++;
        const name = `Room ${counter++}`;
        used.add(name.toLocaleLowerCase());
        return name;
      });
      numbers.forEach((n) => used.delete(n.toLocaleLowerCase()));
    }
    for (const number of numbers) {
      if (number.length > 40) throw new UserFacingError("Room numbers must be 40 characters or fewer.");
      if (used.has(number.toLocaleLowerCase())) throw new UserFacingError(`Room ${number} is already used in this property.`);
      used.add(number.toLocaleLowerCase());
      room_numbers.push(number);
      room_floors.push(group.floor);
    }
  }
  if (room_numbers.length > 500) throw new UserFacingError("Add up to 500 rooms at a time.");
  return { room_numbers, room_floors, quantity: room_numbers.length };
}

const collapseName = (value: string) => value.trim().replace(/\s+/g, " ");

/**
 * A configuration name no sibling in the room type uses yet. A taken name gets the next free
 * number, counting from the name without its own trailing number ("Garden 2" -> "Garden 3").
 */
export function uniqueConfigName(base: string, units: StayUnit[], group: string): string {
  const names = new Set(units.filter(u => (u.room_type || u.id) === group)
    .map(u => collapseName(configName(u)).toLowerCase()));
  const clean = collapseName(base).slice(0, 60).trimEnd();
  if (clean && !names.has(clean.toLowerCase())) return clean;
  const stem = clean.replace(/\s+\d+$/, "") || clean;
  for (let n = 2; ; n++) {
    const suffix = " " + n;
    const candidate = stem.slice(0, 60 - suffix.length).trimEnd() + suffix;
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
}

/** A copy stays in the source's group but has its own unique guest-facing name. */
export function copyName(source: StayUnit, units: StayUnit[]): string {
  return uniqueConfigName(configName(source), units, source.room_type || source.id);
}

/** The extra facilities the server accepts; anything older is kept as the host's own words. */
export const ROOM_FACILITIES = ["Work desk", "Wardrobe", "TV", "Kitchenette", "Mini fridge"];

/** Older rooms stored "Attached bathroom"; configurations store "Attached" or "Shared". */
export function configurationBathroom(value: unknown): "Attached" | "Shared" {
  return typeof value === "string" && /^shared/i.test(value.trim()) ? "Shared" : "Attached";
}

/** Splits saved facilities into the known list and leftovers, so a copy never sends an unknown one. */
export function seedFacilities(attributes: unknown, custom: string[]): { extras: string[]; custom: string[] } {
  const saved = (attributes as { facilities?: unknown } | null)?.facilities;
  const all = Array.isArray(saved) ? saved.filter((f): f is string => typeof f === "string") : [];
  const extras = all.filter(f => ROOM_FACILITIES.includes(f));
  const seen = new Set(custom.map(f => f.toLowerCase()));
  const leftovers = all.filter(f => !ROOM_FACILITIES.includes(f) && !seen.has(f.toLowerCase()));
  return { extras, custom: [...custom, ...leftovers].slice(0, 10) };
}

export function configurationPhotoSets(source?: StayUnit) {
  if (!source) return [];
  const looks = [...(source.looks ?? [])].sort((a, b) => a.display_order - b.display_order);
  const groups = looks.length ? looks : [{ id: source.id, name: "", media: source.media ?? [] }];
  return groups.map(({ id, name, media }) => ({ id, name, urls: media.map(m => m.url).filter(Boolean) }));
}

/** Shows the server's own reason for a refused stay save; the shared mapper hides it behind "That step is not available". */
export function configurationErrorMessage(reason: unknown): string {
  if (isApiRequestError(reason) && reason.code === "stay_state_invalid" && reason.message) return reason.message;
  return friendlyErrorMessage(reason);
}

const ORDINAL_SUFFIX = ["th", "st", "nd", "rd"];
function ordinal(n: number): string {
  const tens = n % 100;
  return `${n}${(tens >= 11 && tens <= 13) ? "th" : ORDINAL_SUFFIX[n % 10] ?? "th"}`;
}

const FLOOR_WORD_NUMBERS: Record<string, number> = Object.fromEntries(
  [
    ["zero"], ["one", "first"], ["two", "second"], ["three", "third"], ["four", "fourth"], ["five", "fifth"],
    ["six", "sixth"], ["seven", "seventh"], ["eight", "eighth"], ["nine", "ninth"], ["ten", "tenth"],
    ["eleven", "eleventh"], ["twelve", "twelfth"], ["thirteen", "thirteenth"], ["fourteen", "fourteenth"],
    ["fifteen", "fifteenth"], ["sixteen", "sixteenth"], ["seventeen", "seventeenth"], ["eighteen", "eighteenth"],
    ["nineteen", "nineteenth"], ["twenty", "twentieth"],
  ].flatMap((words, index) => words.map((word) => [word, index] as const)),
);
const FLOOR_WORDS = "(?:floor|flr|fl|level|lvl|storey|story)";
const NUMBERED_FLOOR = new RegExp(`^(?:${FLOOR_WORDS}\\s*(?:no\\.?|number|#)?\\s*)?(\\d{1,3}|[a-z]+)\\s*(?:st|nd|rd|th)?(?:\\s*${FLOOR_WORDS})?$`);
const BASEMENT_FLOOR = /^(?:b|basement|cellar)\s*(\d{0,2})(?:\s*floor)?$/;
const NAMED_FLOORS: Record<string, string> = {
  ...Object.fromEntries(["g", "gf", "grd", "ground", "ground floor", "ground level", "g floor", "gr"].map((k) => [k, "Ground floor"])),
  ...Object.fromEntries(["lg", "lgf", "lower ground", "lower ground floor"].map((k) => [k, "Lower ground floor"])),
  ...Object.fromEntries(["ug", "ugf", "upper ground", "upper ground floor"].map((k) => [k, "Upper ground floor"])),
  ...Object.fromEntries(["terrace", "roof", "rooftop", "roof top", "terrace floor", "roof floor"].map((k) => [k, "Terrace"])),
};

/**
 * One spelling per floor, the same rule the server saves with (`backend/apps/stay/floors.py`):
 * "floor 1", "1 floor", "first floor" and "1ST FLR" are all "1st floor"; "G" is "Ground floor".
 */
export function standardFloor(name: string): string {
  const cleaned = name.replace(/-/g, " ").replace(/\s+/g, " ").trim().replace(/^[ .,]+|[ .,]+$/g, "");
  if (!cleaned) return "";
  const key = cleaned.toLowerCase();
  if (NAMED_FLOORS[key]) return NAMED_FLOORS[key];
  const basement = BASEMENT_FLOOR.exec(key);
  if (basement) {
    const level = Number(basement[1] || 1);
    return level <= 1 ? "Basement" : `Basement ${level}`;
  }
  const numbered = NUMBERED_FLOOR.exec(key);
  if (numbered) {
    const token = numbered[1]!;
    const number = /^\d+$/.test(token) ? Number(token) : FLOOR_WORD_NUMBERS[token];
    if (number === 0) return "Ground floor";
    if (number !== undefined && number <= 200) return `${ordinal(number)} floor`;
  }
  return cleaned[0]!.toUpperCase() + cleaned.slice(1);
}

/** Floors offered for a room without typing: ground to 10th, as hosts usually name them. */
export const PRESET_FLOORS = ["Ground floor", ...Array.from({ length: 10 }, (_, index) => `${ordinal(index + 1)} floor`)];

/** The floors a room can be put on: the presets, then any the property already uses. */
export function floorChoices(managed: readonly string[] | null | undefined, current = ""): string[] {
  const seen = new Set<string>();
  return [...PRESET_FLOORS, ...(managed ?? []), ...(current ? [current] : [])]
    .map(standardFloor)
    .filter((floor) => {
      if (!floor || seen.has(floor)) return false;
      seen.add(floor);
      return true;
    });
}

/** A new room's floor until the host picks another: the property's first floor, else ground. */
export function defaultRoomFloor(managed: readonly string[] | null | undefined): string {
  return managed?.[0] ?? "Ground floor";
}
