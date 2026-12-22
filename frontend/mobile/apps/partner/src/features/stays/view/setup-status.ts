// Ported from frontend/apps/partner/features/stays/view/setup-status.ts

/** The property's own pages, one topic each, asked before it is saved. */
export const DETAIL_STEPS = ["type", "name", "about", "amenities", "photos"] as const;
export type DetailStep = (typeof DETAIL_STEPS)[number];

/** Every page of listing a property, in order: what "Step n of 8" counts. Each room is put on
 * its floor in the rooms step, so floors have no page of their own. */
export const FLOW_STEPS = [...DETAIL_STEPS, "rooms", "visits", "review"] as const;
export type FlowStep = (typeof FLOW_STEPS)[number];

export const FLOW_STEP_LABEL: Record<FlowStep, string> = {
  type: "stays.setup.step.category",
  name: "stays.setup.step.name",
  about: "stays.setup.step.about",
  amenities: "stays.setup.step.amenities",
  photos: "stays.setup.step.photos",
  rooms: "stays.setup.step.rooms",
  visits: "stays.setup.step.visits",
  review: "stays.setup.step.publish",
};

/** What the setup reads from a property, whichever query fetched it. */
type SetupData = {
  managed_floors?: readonly string[];
  units?: readonly { rooms?: readonly unknown[] }[];
  visit_slots?: readonly unknown[];
  visits_enabled?: boolean;
  moderation_status?: string;
};

/** A page of a saved property's setup. Its type has none: it is fixed. */
export const SAVED_STEPS = ["name", "about", "amenities", "photos", "rooms", "visits", "review"] as const;
export type SavedStep = (typeof SAVED_STEPS)[number];

export function stepPath(propertyId: string, step: SavedStep | "done"): string {
  return `/stays/properties/${propertyId}/setup?step=${step}`;
}

/** Where "Finish setup" lands: the first thing a guest would still miss. Visits are optional. */
export function firstOpenStep(property: SetupData): "rooms" | "review" {
  return (property.units ?? []).some((unit) => (unit.rooms ?? []).length > 0) ? "review" : "rooms";
}

/** Which pages of a saved property are finished, for the step list. */
export function savedStepDone(property: SetupData, step: FlowStep): boolean {
  switch (step) {
    case "rooms":
      return (property.units ?? []).some((unit) => (unit.rooms ?? []).length > 0);
    case "visits":
      return (property.visit_slots ?? []).length > 0 || property.visits_enabled === false;
    case "review":
      return property.moderation_status !== "DRAFT" && property.moderation_status !== "REJECTED";
    default:
      return true;
  }
}
