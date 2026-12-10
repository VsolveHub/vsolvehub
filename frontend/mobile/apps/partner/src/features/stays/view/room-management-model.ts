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

export function buildRoomInventory(groups: InitialRoomGroup[], existing: StayRoom[]) {
  const used = new Set(existing.map((r) => r.number.toLocaleLowerCase()));
  const room_numbers: string[] = [];
  const room_floors: string[] = [];
  let counter = 1;
  for (const group of groups) {
    let numbers: string[];
    if (group.mode === "numbers") {
      numbers = group.numbers.split(",").map((n) => n.trim()).filter(Boolean);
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


const MAX_ROOMS_PER_ENTRY = 50;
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
