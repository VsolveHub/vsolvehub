import { expect, it } from "vitest";
import type { StayUnit } from "../queries";
import { configurationBathroom, configurationPhotoSets, configurationsWithoutPhoto, copyName, missingRoomBatches, roomNumberCount, seedFacilities, uniqueConfigName } from "./room-management-model";

it("names a sibling copy without clashing with the first configuration or another type", () => {
  const source = { id: "b", room_type: "a", configuration_name: "AC Garden" } as StayUnit;
  const root = { id: "a", configuration_name: "ac  garden 2" } as StayUnit;
  const other = { id: "x", configuration_name: "AC Garden 3" } as StayUnit;
  expect(copyName(source, [root, source, other])).toBe("AC Garden 3");
  expect(copyName({ ...source, configuration_name: "x".repeat(60) }, [source])).toHaveLength(60);
});

it("keeps each photo set separate and leaves the selected source intact", () => {
  const source = {
    id: "b",
    looks: [
      { id: "two", name: "Second", display_order: 1, media: [{ url: "second.jpg" }] },
      { id: "one", name: "First", display_order: 0, media: [{ url: "first.jpg" }] },
    ],
  } as StayUnit;
  const draft = configurationPhotoSets(source);
  expect(draft.map(set => set.urls)).toEqual([["first.jpg"], ["second.jpg"]]);
  draft[0]?.urls.pop();
  expect(configurationPhotoSets(source)[0]?.urls).toEqual(["first.jpg"]);
  expect(source.looks?.[0]?.id).toBe("two");
});

it("numbers a copy of a copy from the name without its own number", () => {
  const first = { id: "a", configuration_name: "AC · attached bathroom" } as StayUnit;
  const second = { id: "b", room_type: "a", configuration_name: "AC · attached bathroom 2" } as StayUnit;
  expect(copyName(second, [first, second])).toBe("AC · attached bathroom 3");
  expect(uniqueConfigName("AC · attached bathroom", [first, second], "a")).toBe("AC · attached bathroom 3");
  expect(uniqueConfigName("AC · shared bathroom", [first, second], "a")).toBe("AC · shared bathroom");
});

it("reads older bathroom and facility values so a copy can be saved", () => {
  expect(configurationBathroom("Attached bathroom")).toBe("Attached");
  expect(configurationBathroom("Shared bathroom")).toBe("Shared");
  expect(configurationBathroom(undefined)).toBe("Attached");
  const seeded = seedFacilities({ facilities: ["TV", "Balcony chair"] }, ["Fan"]);
  expect(seeded).toEqual({ extras: ["TV"], custom: ["Fan", "Balcony chair"] });
});

it("counts a typed range as the rooms it will create", () => {
  expect(roomNumberCount("101-110")).toBe(10);
  expect(roomNumberCount("101-103, 110, G1")).toBe(5);
  expect(roomNumberCount("")).toBe(0);
  // An unreadable entry still counts, and saving names the problem.
  expect(roomNumberCount("110-101, 120")).toBe(2);
});

it("flags every photo set that has rooms but no photo", () => {
  const withPhoto = { id: "a", name: "Single", rooms: [{ look: "l1" }], looks: [{ id: "l1", name: "", media: [{ url: "a.jpg" }] }] } as unknown as StayUnit;
  const bare = { id: "b", name: "Single", room_type: "a", configuration_name: "AC", rooms: [{ look: "l2" }], looks: [{ id: "l2", name: "", media: [] }] } as unknown as StayUnit;
  const secondSet = { id: "c", name: "Double", rooms: [{ look: "l3" }, { look: "l4" }], looks: [{ id: "l3", name: "", media: [{ url: "c.jpg" }] }, { id: "l4", name: "Balcony", media: [] }] } as unknown as StayUnit;
  const unusedSet = { id: "d", name: "Suite", rooms: [{ look: "l5" }], looks: [{ id: "l5", name: "", media: [{ url: "d.jpg" }] }, { id: "l6", name: "Spare", media: [] }] } as unknown as StayUnit;
  const empty = { id: "e", name: "Studio", rooms: [], looks: [] } as unknown as StayUnit;
  expect(configurationsWithoutPhoto([withPhoto, bare, secondSet, unusedSet, empty])).toEqual(["Single · AC", "Double · Balcony"]);
});

it("retries only the rooms the server does not already have", () => {
  const inventory = { room_numbers: ["101", "102", "201"], room_floors: ["Ground", "Ground", "First"] };
  const saved = [{ id: "u", rooms: [{ number: "101", floor: "Ground" }, { number: "102", floor: "Ground" }] }] as unknown as StayUnit[];
  expect(missingRoomBatches(inventory, saved, "u")).toEqual([{ floor: "First", numbers: ["201"] }]);
  expect(() => missingRoomBatches(inventory, saved, "other")).toThrow();
});
