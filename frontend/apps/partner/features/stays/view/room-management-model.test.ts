import { describe, expect, it } from "vitest";

import type { StayRoom, StayUnit } from "../queries";
import { buildRoomInventory, matchingRooms, roomGroups } from "./room-management-model";

describe("configuration inventory", () => {
  it("groups configurations by the root id without combining unrelated types with equal names", () => {
    const units = [
      { id: "a", name: "Single", room_type: null },
      { id: "b", name: "Single", room_type: "a" },
      { id: "c", name: "Single", room_type: null },
    ] as StayUnit[];
    expect(roomGroups(units).map((g) => g.configurations.map((u) => u.id))).toEqual([["a", "b"], ["c"]]);
  });
  it("assigns each floor to its physical rooms", () => {
    const result = buildRoomInventory([
      { id: 1, floor: "Ground", mode: "numbers", numbers: "101, 102", quantity: "1" },
      { id: 2, floor: "1st floor", mode: "numbers", numbers: "201", quantity: "1" },
    ], []);
    expect(result.room_numbers).toEqual(["101", "102", "201"]);
    expect(result.room_floors).toEqual(["Ground", "Ground", "1st floor"]);
    expect(result.quantity).toBe(3);
  });
  it("rejects duplicate numbers across floor groups and existing inventory, ignoring case", () => {
    expect(() => buildRoomInventory([{ id: 1, floor: "Ground", mode: "numbers", numbers: "A1", quantity: "1" }], [{ number: "a1" }] as StayRoom[])).toThrow("already used");
    expect(() => buildRoomInventory([
      { id: 1, floor: "Ground", mode: "numbers", numbers: "101", quantity: "1" },
      { id: 2, floor: "1st floor", mode: "numbers", numbers: "101", quantity: "1" },
    ], [])).toThrow("already used");
  });
  it("generates unused labels and rejects invalid quantities", () => {
    expect(buildRoomInventory([{ id: 1, floor: "", mode: "quantity", quantity: "2", numbers: "" }], [{ number: "Room 1" }] as StayRoom[]).room_numbers).toEqual(["Room 2", "Room 3"]);
    expect(() => buildRoomInventory([{ id: 1, floor: "", mode: "quantity", quantity: "1.5", numbers: "" }], [])).toThrow("quantity");
  });
  it("combines availability and floor filters", () => {
    const rooms = [{ number: "101", floor: "Ground", status: "AVAILABLE" }, { number: "102", floor: "Ground", status: "BOOKED" }, { number: "201", floor: "1st floor", status: "AVAILABLE" }] as StayRoom[];
    expect(matchingRooms(rooms, "AVAILABLE", "Ground").map((r) => r.number)).toEqual(["101"]);
  });
});
