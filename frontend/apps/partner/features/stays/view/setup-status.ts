import type { StayProperty } from "../queries";

/** A room that has no priced bed or unit yet, with the room type it belongs to. */
export type UnpricedRoom = {
  room: NonNullable<NonNullable<StayProperty["units"]>[number]["rooms"]>[number];
  unit: NonNullable<StayProperty["units"]>[number];
};

/**
 * What online booking setup still lacks, mirroring the server's publish rule.
 * Null for a property that never started that setup: it publishes as an enquiry listing.
 */
export function setupGaps(property: StayProperty): { unpriced: UnpricedRoom[]; settingsPending: boolean } | null {
  const fields = property.structured_fields as Record<string, unknown> | null | undefined;
  const policy = fields?.stay_platform as { enabled?: boolean } | undefined;
  if (!policy) return null;
  const unpriced = (property.units ?? [])
    .flatMap((unit) => (unit.rooms ?? []).map((room) => ({ unit, room })))
    .filter(({ room }) => room.space_count === 0)
    .sort((a, b) => a.room.number.localeCompare(b.room.number, undefined, { numeric: true }));
  return { unpriced, settingsPending: !policy.enabled };
}
