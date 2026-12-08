import type { StayProperty } from "../queries";

/** The listing setup's steps after the property itself exists, in order. */
export const SETUP_STEPS = ["floors", "rooms", "visits", "review"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/**
 * The property's own pages, one topic each: asked before it is saved, and editable on the same
 * pages afterwards. Its type is fixed once the property exists.
 */
export const DETAIL_STEPS = ["type", "name", "about", "amenities", "photos"] as const;
export type DetailStep = (typeof DETAIL_STEPS)[number];
/** The detail pages that still open once the property is saved: all but its type. */
export const EDITABLE_DETAIL_STEPS = ["name", "about", "amenities", "photos"] as const;
export type EditableDetailStep = (typeof EDITABLE_DETAIL_STEPS)[number];

/** Every page of listing a property, in order: what "Step n of 9" counts. */
export const FLOW_STEPS = [...DETAIL_STEPS, ...SETUP_STEPS] as const;
export type FlowStep = (typeof FLOW_STEPS)[number];

export const FLOW_STEP_LABEL: Record<FlowStep, string> = {
  type: "stays.setup.step.category",
  name: "stays.setup.step.name",
  about: "stays.setup.step.about",
  amenities: "stays.setup.step.amenities",
  photos: "stays.setup.step.photos",
  floors: "stays.setup.step.floors",
  rooms: "stays.setup.step.rooms",
  visits: "stays.setup.step.visits",
  review: "stays.setup.step.publish",
};

/** A saved property's page in the setup route. Its type has no page there: it is fixed. */
export function stepPath(propertyId: string, step: Exclude<FlowStep, "type"> | "done"): string {
  return `/stays/properties/${propertyId}/setup?step=${step}`;
}

export function flowPosition(step: FlowStep): number {
  return FLOW_STEPS.indexOf(step) + 1;
}

export function previousFlowStep(step: FlowStep): FlowStep | null {
  const index = FLOW_STEPS.indexOf(step);
  return index > 0 ? FLOW_STEPS[index - 1]! : null;
}

export function nextFlowStep(step: FlowStep): FlowStep | null {
  const index = FLOW_STEPS.indexOf(step);
  return index >= 0 && index < FLOW_STEPS.length - 1 ? FLOW_STEPS[index + 1]! : null;
}

/**
 * Where "Finish setup" lands: the first thing a guest would still miss.
 *
 * Floors come first because every room sits on one, then at least one room (which only exists
 * inside a priced room type). Visiting hours are optional, so a property with rooms goes
 * straight to the check-and-publish step. There is no booking-settings step: stays launch
 * enquiry and visits only (owner decision, 8 December 2026).
 */
export function firstOpenStep(property: Pick<StayProperty, "managed_floors" | "units">): SetupStep {
  if (!(property.managed_floors ?? []).length) return "floors";
  const rooms = (property.units ?? []).reduce((n, unit) => n + (unit.rooms?.length ?? 0), 0);
  if (!rooms) return "rooms";
  return "review";
}

/** Which pages of a saved property are finished, for the step list. */
export function savedStepDone(
  property: Pick<StayProperty, "managed_floors" | "units" | "visit_slots" | "visits_enabled" | "moderation_status">,
  step: FlowStep,
): boolean {
  switch (step) {
    case "floors":
      return (property.managed_floors ?? []).length > 0;
    case "rooms":
      return (property.units ?? []).some((unit) => (unit.rooms ?? []).length > 0);
    case "visits":
      return (property.visit_slots ?? []).length > 0 || property.visits_enabled === false;
    case "review":
      return property.moderation_status !== "DRAFT" && property.moderation_status !== "REJECTED";
    default:
      // The property exists, so everything it was created with is there.
      return true;
  }
}
