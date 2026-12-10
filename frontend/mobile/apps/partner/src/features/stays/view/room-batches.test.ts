import { missingRoomBatches } from "./room-management-model";
import type { StayUnit } from "../room-management-queries";
it("does not duplicate rooms when retrying a partial or unacknowledged batch", () => {
  const inventory = { room_numbers: ["101", "102"], room_floors: ["Ground", "Ground"] };
  const units = [{ id: "unit", rooms: [{ number: "101", floor: "Ground" }] }] as Pick<StayUnit, "id" | "rooms">[];
  expect(missingRoomBatches(inventory, units, "unit")).toEqual([{ floor: "Ground", numbers: ["102"] }]);
  expect(() => missingRoomBatches(inventory, units, "other")).toThrow("already exists");
});
