// Ported from frontend/apps/partner/features/stays/view/stay-form-helpers.ts
// The question lists come from the server (`property_schema`); these only read them.
import type { useT } from "@vsolve/mobile-ui";

type Translate = ReturnType<typeof useT>;

export type SchemaProperty = { type?: string; enum?: unknown[] };

export function schemaPropertyMap(schema: Record<string, unknown> | undefined): Record<string, SchemaProperty> {
  const props = schema?.properties;
  if (!props || typeof props !== "object" || Array.isArray(props)) return {};
  return props as Record<string, SchemaProperty>;
}

export function schemaRequiredKeys(schema: Record<string, unknown> | undefined): Set<string> {
  const required = schema?.required;
  if (!Array.isArray(required)) return new Set();
  return new Set(required.filter((key): key is string => typeof key === "string"));
}

/** Catalogue keys for the schema questions we have a proper name for. */
const FIELD_LABEL_KEYS: Record<string, string> = {
  ac: "stays.field.ac",
  bathroom: "stays.field.bathroom",
  furnishing: "stays.field.furnishing",
  food: "stays.field.food",
  tier: "stays.field.tier",
  gender: "stays.field.gender",
  occupant: "stays.field.occupant",
  hostel_type: "stays.field.hostelType",
  wifi: "stays.field.wifi",
  layout: "stays.field.layout",
  parking: "stays.field.parking",
  property_type: "stays.field.propertyType",
  duration: "stays.field.duration",
  stay_type: "stays.field.stayType",
  capacity: "stays.field.capacity",
  listing_type: "stays.field.listingType",
  star_rating: "stays.field.starRating",
};

export function labelFor(key: string, t: Translate): string {
  const labelKey = FIELD_LABEL_KEYS[key];
  if (labelKey) return t(labelKey);
  return key.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * Schema answers as typed (all strings) to the values the server stores.
 * Returns the first missing required question instead when there is one.
 */
export function collectSchemaAnswers(
  schema: Record<string, unknown> | undefined,
  answers: Record<string, string>,
  t: Translate,
): { values: Record<string, string | number | boolean> } | { missing: string } {
  const props = schemaPropertyMap(schema);
  const required = schemaRequiredKeys(schema);
  const values: Record<string, string | number | boolean> = {};
  for (const key of Object.keys(props)) {
    const raw = answers[key]?.trim() ?? "";
    if (!raw) {
      if (required.has(key)) return { missing: labelFor(key, t) };
      continue;
    }
    if (props[key]?.type === "boolean") values[key] = raw === "true";
    else if (props[key]?.type === "number") values[key] = Number(raw);
    else values[key] = raw;
  }
  return { values };
}

export function answersFrom(values: unknown): Record<string, string> {
  if (!values || typeof values !== "object" || Array.isArray(values)) return {};
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)]));
}

/** Which of the server's facilities a saved property has ticked. */
export function amenitiesFrom(
  fields: unknown,
  options: readonly { key: string }[] | undefined,
): Record<string, boolean> {
  const values = fields && typeof fields === "object" ? (fields as Record<string, unknown>) : {};
  return Object.fromEntries((options ?? []).map(({ key }) => [key, values[key] === true]));
}

/** The facilities the host typed in. The API sends them; the app's own property type omits them. */
export function customAmenitiesFrom(property: object): string[] {
  const list: unknown = "custom_amenities" in property ? property.custom_amenities : [];
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
}

/** A whole number of at least `min`, typed exactly (no "2.5", no "2 nights"); otherwise null. */
export function wholeNumber(input: string, min = 1): number | null {
  const value = Number.parseInt(input.trim(), 10);
  if (!Number.isFinite(value) || value < min || String(value) !== input.trim()) return null;
  return value;
}
