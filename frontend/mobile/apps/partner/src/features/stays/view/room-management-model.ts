// Ported from frontend/apps/partner/features/stays/view/room-management-model.ts
import type { StayProperty, StayRoom, StayUnit } from "../room-management-queries";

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

export function configurationFacilities(unit: Pick<StayUnit, "attributes">): string[] {
  const a = (unit.attributes ?? {}) as Record<string, unknown>;
  return [
    typeof a.ac === "string" ? a.ac : null,
    a.balcony === "Private" ? "Private balcony" : a.balcony === "Shared" ? "Shared balcony" : null,
    typeof a.bathroom === "string" ? `${a.bathroom} bathroom` : null,
    typeof a.furnishing === "string" ? a.furnishing : null,
    ...(Array.isArray(a.facilities) ? a.facilities.filter((f): f is string => typeof f === "string") : []),
  ].filter((v): v is string => Boolean(v));
}

export function configName(unit: StayUnit): string {
  return unit.configuration_name || configurationFacilities(unit).slice(0, 2).join(" · ") || "Standard";
}

export function matchingRooms(rooms: StayRoom[], status: string, floor: string): StayRoom[] {
  return rooms.filter((r) => (!status || r.status === status) && (!floor || (r.floor || "__none__") === floor));
}

export function roomTypeSuggestions(property: StayProperty, suggestions?: string[]): string[] {
  if (suggestions?.length) return suggestions;
  return property.room_style === "SHARED"
    ? ["Single Room", "Double Sharing", "Triple Sharing", "Four Sharing", "Dormitory Bed"]
    : ["Single Room", "Double Room", "Deluxe Room", "Executive Room", "Studio", "Suite", "1 BHK", "2 BHK", "3 BHK"];
}

export type InitialRoomGroup = { id: number; floor: string; mode: "numbers" | "quantity"; numbers: string; quantity: string };

export const MAX_ROOMS_PER_ENTRY = 50;

export type RoomNumberProblem = "mixedPrefix" | "backwards" | "tooMany" | "repeated";

/**
 * A room-number entry the host has to fix. `code` lets a screen show it in the host's language;
 * the English message stays for callers that show `message` as it is.
 */
export class RoomNumberError extends Error {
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
export function roomBatches(inventory: { room_numbers: string[]; room_floors: string[] }): { floor: string; numbers: string[] }[] {
  const byFloor = new Map<string, string[]>();
  inventory.room_numbers.forEach((number, index) => {
    const floor = inventory.room_floors[index] ?? "";
    byFloor.set(floor, [...(byFloor.get(floor) ?? []), number]);
  });
  const batches: { floor: string; numbers: string[] }[] = [];
  for (const [floor, numbers] of byFloor) {
    for (let start = 0; start < numbers.length; start += MAX_ROOMS_PER_ENTRY) {
      batches.push({ floor, numbers: numbers.slice(start, start + MAX_ROOMS_PER_ENTRY) });
    }
  }
  return batches;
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
      if (!numbers.length) throw new Error("Enter room numbers, or choose Enter quantity.");
    } else {
      const count = Number(group.quantity);
      if (!Number.isInteger(count) || count < 1 || count > 500) throw new Error("Enter a quantity between 1 and 500.");
      numbers = Array.from({ length: count }, () => {
        while (used.has(`room ${counter}`)) counter++;
        const name = `Room ${counter++}`;
        used.add(name.toLocaleLowerCase());
        return name;
      });
      numbers.forEach((n) => used.delete(n.toLocaleLowerCase()));
    }
    for (const number of numbers) {
      if (number.length > 40) throw new Error("Room numbers must be 40 characters or fewer.");
      if (used.has(number.toLocaleLowerCase())) throw new Error(`Room ${number} is already used in this property.`);
      used.add(number.toLocaleLowerCase());
      room_numbers.push(number);
      room_floors.push(group.floor);
    }
  }
  if (room_numbers.length > 500) throw new Error("Add up to 500 rooms at a time.");
  return { room_numbers, room_floors, quantity: room_numbers.length };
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
        throw new Error("This room number already exists in the property.");
      }
      return false;
    });
    return numbers.length ? [{ ...batch, numbers }] : [];
  });
}
