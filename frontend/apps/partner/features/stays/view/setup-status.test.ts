import { describe, expect, it } from "vitest";

import type { StayProperty } from "../queries";
import {
  FLOW_STEPS,
  firstOpenStep,
  flowPosition,
  nextFlowStep,
  previousFlowStep,
  savedStepDone,
  stepPath,
} from "./setup-status";

const property = (floors: string[], roomsPerType: number[]) =>
  ({
    managed_floors: floors,
    units: roomsPerType.map((count, index) => ({
      name: `Type ${index}`,
      rooms: Array.from({ length: count }, (_, n) => ({ number: String(100 + n) })),
    })),
  }) as unknown as StayProperty;

describe("firstOpenStep", () => {
  it("starts at floors when the property has none", () => {
    expect(firstOpenStep(property([], [2]))).toBe("floors");
  });

  it("asks for rooms when room types exist but hold no room", () => {
    expect(firstOpenStep(property(["Ground floor"], [0, 0]))).toBe("rooms");
    expect(firstOpenStep(property(["Ground floor"], []))).toBe("rooms");
  });

  it("goes to check-and-publish once there is a floor and a room; visiting hours are optional", () => {
    expect(firstOpenStep(property(["Ground floor"], [0, 3]))).toBe("review");
  });
});

describe("the nine pages of listing a property", () => {
  it("counts the property's own pages first, then the setup pages", () => {
    expect(FLOW_STEPS).toEqual(["type", "name", "about", "amenities", "photos", "floors", "rooms", "visits", "review"]);
    expect(flowPosition("type")).toBe(1);
    expect(flowPosition("floors")).toBe(6);
    expect(flowPosition("review")).toBe(9);
  });

  it("steps back from floors to the photos page, and nowhere before the type", () => {
    expect(previousFlowStep("floors")).toBe("photos");
    expect(previousFlowStep("name")).toBe("type");
    expect(previousFlowStep("type")).toBeNull();
    expect(nextFlowStep("photos")).toBe("floors");
    expect(nextFlowStep("review")).toBeNull();
  });

  it("opens a saved property's page by its step name", () => {
    expect(stepPath("p1", "photos")).toBe("/stays/properties/p1/setup?step=photos");
    expect(stepPath("p1", "done")).toBe("/stays/properties/p1/setup?step=done");
  });

  it("ticks a saved property's pages by what it holds", () => {
    const draft = { ...property([], []), visit_slots: [], visits_enabled: true, moderation_status: "DRAFT" } as StayProperty;
    expect(savedStepDone(draft, "photos")).toBe(true);
    expect(savedStepDone(draft, "floors")).toBe(false);
    expect(savedStepDone(draft, "rooms")).toBe(false);
    expect(savedStepDone(draft, "visits")).toBe(false);
    expect(savedStepDone(draft, "review")).toBe(false);

    const ready = {
      ...property(["Ground floor"], [2]),
      visit_slots: [],
      visits_enabled: false,
      moderation_status: "PENDING",
    } as unknown as StayProperty;
    expect(savedStepDone(ready, "floors")).toBe(true);
    expect(savedStepDone(ready, "rooms")).toBe(true);
    // Turning visits off is an answer too.
    expect(savedStepDone(ready, "visits")).toBe(true);
    expect(savedStepDone(ready, "review")).toBe(true);
  });
});
