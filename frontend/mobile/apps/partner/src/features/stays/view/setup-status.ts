// Ported from frontend/apps/partner/features/stays/view/setup-status.ts

/** The property's own pages, one topic each, asked before it is saved. */
export const DETAIL_STEPS = ["type", "name", "about", "amenities", "photos"] as const;
export type DetailStep = (typeof DETAIL_STEPS)[number];

/** Every page of listing a property, in order: what "Step n of 9" counts. */
export const FLOW_STEPS = [...DETAIL_STEPS, "floors", "rooms", "visits", "review"] as const;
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
