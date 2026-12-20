import { describe, expect, it } from "vitest";

import type { StayUnit } from "../queries";
import { ALL_FLOORS, NO_FLOOR, floorChoices, floorTabs, hasMoreFloors } from "./room-management-model";

describe("floors are picked from one fixed list", () => {
  it("lists every floor once, lowest first", () => {
    expect(ALL_FLOORS[0]).toBe("Basement 2");
    expect(ALL_FLOORS).toContain("1st floor");
    expect(ALL_FLOORS).toContain("50th floor");
    expect(ALL_FLOORS.at(-1)).toBe("Terrace");
    expect(new Set(ALL_FLOORS).size).toBe(ALL_FLOORS.length);
  });

  it("offers the common floors first, plus any the property already uses", () => {
    const choices = floorChoices(["14th floor"]);
    expect(choices).toEqual(expect.arrayContaining(["Basement", "Ground floor", "10th floor", "14th floor", "Terrace"]));
    expect(choices).not.toContain("11th floor");
    expect(choices.indexOf("10th floor")).toBeLessThan(choices.indexOf("14th floor"));
    expect(choices.indexOf("14th floor")).toBeLessThan(choices.indexOf("Terrace"));
  });

  it("shows every floor after More floors, and has nothing more to show then", () => {
    expect(hasMoreFloors([])).toBe(true);
    expect(floorChoices([], "", true)).toEqual(ALL_FLOORS);
  });

  it("never offers a name that is not on the list", () => {
    expect(floorChoices(["Annexe"], "Flor 1")).not.toContain("Annexe");
    expect(floorChoices(["Annexe"], "Flor 1")).not.toContain("Flor 1");
  });
});

describe("floor tabs on the Rooms page", () => {
  it("lists only floors with rooms, lowest first, with counts and no-floor rooms last", () => {
    const room = (floor: string) => ({ floor }) as NonNullable<StayUnit["rooms"]>[number];
    const units = [
      { rooms: [room("2nd floor"), room("Ground floor"), room("")] },
      { rooms: [room("Ground floor"), room("Terrace")] },
    ] as StayUnit[];
    expect(floorTabs(units)).toEqual([
      { floor: "Ground floor", count: 2 },
      { floor: "2nd floor", count: 1 },
      { floor: "Terrace", count: 1 },
      { floor: NO_FLOOR, count: 1 },
    ]);
    expect(floorTabs([])).toEqual([]);
  });
});
