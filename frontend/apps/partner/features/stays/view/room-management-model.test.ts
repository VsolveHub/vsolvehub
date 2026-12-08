import { describe, expect, it } from "vitest";

import type { StayRoom, StayUnit } from "../queries";
import {
  buildRoomInventory,
  matchingRooms,
  parseRoomNumbers,
  roomBatches,
  RoomNumberError,
  roomGroups,
} from "./room-management-model";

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

describe("parseRoomNumbers", () => {
  const problem = (input: string) => {
    try {
      parseRoomNumbers(input);
    } catch (cause) {
      return cause instanceof RoomNumberError ? [cause.code, cause.part] : ["other", String(cause)];
    }
    return null;
  };

  it("expands ranges and keeps single numbers, in the order typed", () => {
    expect(parseRoomNumbers("101-103, 110, G1")).toEqual(["101", "102", "103", "110", "G1"]);
    expect(parseRoomNumbers(" 201 – 202 ,, ")).toEqual(["201", "202"]);
  });

  it("keeps the prefix and the zero padding of a range", () => {
    expect(parseRoomNumbers("G01-G03")).toEqual(["G01", "G02", "G03"]);
    expect(parseRoomNumbers("A8-10")).toEqual(["A8", "A9", "A10"]);
  });

  it("returns nothing for an empty entry", () => {
    expect(parseRoomNumbers("  ,  ")).toEqual([]);
  });

  it("refuses mixed prefixes, backwards ranges and ranges over the limit, with a code", () => {
    expect(problem("A1-B3")).toEqual(["mixedPrefix", "A1-B3"]);
    expect(problem("105-101")).toEqual(["backwards", "105-101"]);
    expect(problem("1-51")).toEqual(["tooMany", "1-51"]);
    expect(parseRoomNumbers("1-50")).toHaveLength(50);
  });

  it("refuses a number listed twice, ignoring case", () => {
    expect(problem("101-103, 102")).toEqual(["repeated", "102"]);
    expect(problem("g1, G1")).toEqual(["repeated", "G1"]);
  });
});

describe("roomBatches", () => {
  it("sends a new room type's rooms floor by floor, in the order typed", () => {
    expect(
      roomBatches({ room_numbers: ["101", "G1", "102"], room_floors: ["1st floor", "Ground floor", "1st floor"] }),
    ).toEqual([
      { floor: "1st floor", numbers: ["101", "102"] },
      { floor: "Ground floor", numbers: ["G1"] },
    ]);
  });

  it("splits a floor into calls of at most 50 rooms", () => {
    const numbers = Array.from({ length: 120 }, (_, index) => String(index + 1));
    const batches = roomBatches({ room_numbers: numbers, room_floors: numbers.map(() => "Ground floor") });
    expect(batches.map((batch) => batch.numbers.length)).toEqual([50, 50, 20]);
    expect(batches.flatMap((batch) => batch.numbers)).toEqual(numbers);
  });

  it("makes no call when there are no rooms", () => {
    expect(roomBatches({ room_numbers: [], room_floors: [] })).toEqual([]);
  });
});
